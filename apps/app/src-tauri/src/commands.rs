//! Runs the vendor CLIs, `gh` for pull requests and research clones, and
//! `git` to keep those clones fresh, as child processes.
//!
//! The webview decides the program and arguments (see `packages/ai/src/cli.ts`);
//! this side owns the process: a private temp dir as cwd (or the one the
//! webview names), files written before start and read after exit, stdin
//! piped, and a kill switch keyed by run id so an abandoned critique does not
//! keep burning the user's plan.

use serde::{Deserialize, Serialize};
use shared_child::SharedChild;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

/// Only these programs may be spawned. The webview names one; it does not pass a path.
/// GitHub access goes through the writer's own `gh` login, as inference goes through theirs.
const ALLOWED: &[&str] = &["claude", "codex", "gh", "git"];

/// `git` runs only to refresh Stet's own research clones: exactly these
/// argument lists (`packages/ai/src/repos.ts`), and only inside `repos/` in
/// the app's data folder. Anything else is refused before a process starts.
const GIT_ALLOWED: &[&[&str]] = &[
    &["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "fetch", "--quiet", "--depth", "1", "--no-tags", "origin", "HEAD"],
    &["reset", "--quiet", "--hard", "FETCH_HEAD"],
    &["log", "-1", "--format=%H %cI"],
];

/// Refuses a `git` run that is not one of GIT_ALLOWED inside the repos folder.
fn check_git(req: &CommandRequest, data_dir: &std::path::Path) -> Result<(), String> {
    if !GIT_ALLOWED.iter().any(|allowed| allowed.iter().copied().eq(req.args.iter().map(String::as_str))) {
        return Err("Stet runs git only to refresh its research clones".into());
    }
    let cwd = req.cwd.as_deref().ok_or("git needs a research clone to run in")?;
    let repos = data_dir.join("repos").canonicalize().map_err(|e| format!("repos folder: {e}"))?;
    let cwd = std::path::Path::new(cwd).canonicalize().map_err(|e| format!("{cwd}: {e}"))?;
    if cwd == repos || !cwd.starts_with(&repos) {
        return Err("Stet runs git only inside its research clones".into());
    }
    Ok(())
}

type Registry = Arc<Mutex<HashMap<String, Arc<SharedChild>>>>;

/// Children still running, by run id. Managed by Tauri, shared with the blocking threads.
#[derive(Default)]
pub struct Running(Registry);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandRequest {
    program: String,
    args: Vec<String>,
    #[serde(default)]
    stdin: Option<String>,
    /// Working directory; the run's temp dir when absent.
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    files: HashMap<String, String>,
    #[serde(default)]
    read_files: Vec<String>,
}

#[derive(Serialize)]
pub struct CommandResult {
    code: i32,
    stdout: String,
    stderr: String,
    files: HashMap<String, String>,
}

#[tauri::command]
pub async fn run_command(
    app: AppHandle,
    run_id: String,
    req: CommandRequest,
    running: State<'_, Running>,
) -> Result<CommandResult, String> {
    if !ALLOWED.contains(&req.program.as_str()) {
        return Err(format!("{} is not a program Stet runs", req.program));
    }
    if req.program == "git" {
        let data_dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
        check_git(&req, &data_dir)?;
    }
    let registry = Arc::clone(&running.0);
    tauri::async_runtime::spawn_blocking(move || run_blocking(run_id, req, registry))
        .await
        .map_err(|e| e.to_string())?
}

fn run_blocking(run_id: String, req: CommandRequest, registry: Registry) -> Result<CommandResult, String> {
    let dir = tempfile::Builder::new()
        .prefix("stet-")
        .tempdir()
        .map_err(|e| format!("temp dir: {e}"))?;
    let dir_str = dir.path().to_string_lossy().to_string();

    for (name, contents) in &req.files {
        let path = dir.path().join(name);
        if path.parent() != Some(dir.path()) {
            return Err(format!("refusing to write outside the run dir: {name}"));
        }
        std::fs::write(&path, contents).map_err(|e| format!("write {name}: {e}"))?;
    }

    let args: Vec<String> = req.args.iter().map(|a| a.replace("{dir}", &dir_str)).collect();
    let cwd = req.cwd.as_deref().map(std::path::Path::new).unwrap_or(dir.path());
    let mut cmd = Command::new(&req.program);
    cmd.args(&args)
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // No one can answer a password prompt here; fail instead of hanging.
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let child = SharedChild::spawn(&mut cmd).map_err(|e| format!("could not start {}: {e}", req.program))?;
    let child = Arc::new(child);
    registry.lock().unwrap().insert(run_id.clone(), Arc::clone(&child));

    let mut stdin = child.take_stdin();
    let mut stdout = child.take_stdout().expect("stdout piped");
    let mut stderr = child.take_stderr().expect("stderr piped");

    let input = req.stdin.unwrap_or_default();
    let writer = std::thread::spawn(move || {
        if let Some(mut s) = stdin.take() {
            let _ = s.write_all(input.as_bytes());
        }
    });
    let out_reader = std::thread::spawn(move || {
        let mut buf = String::new();
        let _ = stdout.read_to_string(&mut buf);
        buf
    });
    let err_reader = std::thread::spawn(move || {
        let mut buf = String::new();
        let _ = stderr.read_to_string(&mut buf);
        buf
    });

    let status = child.wait().map_err(|e| e.to_string());
    registry.lock().unwrap().remove(&run_id);
    let _ = writer.join();
    let stdout = out_reader.join().unwrap_or_default();
    let stderr = err_reader.join().unwrap_or_default();
    let status = status?;

    let mut files = HashMap::new();
    for name in &req.read_files {
        if let Ok(text) = std::fs::read_to_string(dir.path().join(name)) {
            files.insert(name.clone(), text);
        }
    }

    Ok(CommandResult {
        code: status.code().unwrap_or(-1),
        stdout,
        stderr,
        files,
    })
}

#[tauri::command]
pub fn cancel_command(run_id: String, running: State<'_, Running>) -> Result<(), String> {
    let child = running.0.lock().unwrap().remove(&run_id);
    if let Some(child) = child {
        child.kill().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Version string when `program --version` runs, null when it is not installed.
#[tauri::command]
pub async fn detect_command(program: String) -> Result<Option<String>, String> {
    if !ALLOWED.contains(&program.as_str()) {
        return Err(format!("{program} is not a program Stet runs"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&program);
        cmd.arg("--version").stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        match cmd.output() {
            Ok(out) if !out.status.success() => {
                eprintln!("detect {program}: exit {:?} stderr {}", out.status.code(), String::from_utf8_lossy(&out.stderr));
                None
            }
            Err(e) => {
                eprintln!("detect {program}: {e}");
                None
            }
            Ok(out) => {
                let text = String::from_utf8_lossy(&out.stdout);
                Some(text.lines().next().unwrap_or("").trim().to_string())
            }
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn git(args: &[&str], cwd: Option<&Path>) -> CommandRequest {
        CommandRequest {
            program: "git".into(),
            args: args.iter().map(|a| a.to_string()).collect(),
            stdin: None,
            cwd: cwd.map(|p| p.to_string_lossy().into_owned()),
            files: HashMap::new(),
            read_files: Vec::new(),
        }
    }

    /// A data folder with `repos/owner/repo` (a clone) and `outside/`.
    fn data_dir() -> (tempfile::TempDir, std::path::PathBuf) {
        let data = tempfile::tempdir().unwrap();
        let clone = data.path().join("repos/owner/repo");
        std::fs::create_dir_all(&clone).unwrap();
        std::fs::create_dir_all(data.path().join("outside")).unwrap();
        (data, clone)
    }

    #[test]
    fn allows_each_listed_command_inside_a_clone() {
        let (data, clone) = data_dir();
        for args in GIT_ALLOWED {
            assert_eq!(check_git(&git(args, Some(&clone)), data.path()), Ok(()), "{args:?}");
        }
    }

    #[test]
    fn refuses_arguments_that_are_not_exactly_a_listed_list() {
        let (data, clone) = data_dir();
        let fetch = GIT_ALLOWED[0];
        let reset = GIT_ALLOWED[1];
        let mut extra = fetch.to_vec();
        extra.push("--upload-pack=touch /tmp/pwned");
        let mut reordered = reset.to_vec();
        reordered.swap(2, 3);
        let refused: Vec<Vec<&str>> = vec![
            vec![],
            extra,
            fetch[..fetch.len() - 1].to_vec(),
            reordered,
            // A listed command without the credential override in front of it.
            fetch[4..].to_vec(),
            vec!["clone", "https://example.com/x"],
            vec!["-c", "core.sshCommand=sh", "log", "-1", "--format=%H %cI"],
        ];
        for args in refused {
            assert!(check_git(&git(&args, Some(&clone)), data.path()).is_err(), "{args:?} was allowed");
        }
    }

    #[test]
    fn refuses_a_listed_command_outside_a_clone() {
        let (data, _) = data_dir();
        let log = GIT_ALLOWED[2];
        let repos = data.path().join("repos");
        let outside = data.path().join("outside");
        // `repos/` itself is not a clone, and `..` must not climb out of it.
        let climbing = repos.join("owner/repo/../../../outside");
        for cwd in [&repos, &outside, &climbing, &data.path().to_path_buf()] {
            assert!(check_git(&git(log, Some(cwd)), data.path()).is_err(), "{cwd:?} was allowed");
        }
        assert!(check_git(&git(log, None), data.path()).is_err(), "no cwd was allowed");
        assert!(check_git(&git(log, Some(&repos.join("owner/missing"))), data.path()).is_err());
        // A folder whose name only starts like the repos folder.
        let lookalike = data.path().join("repos-evil/owner/repo");
        std::fs::create_dir_all(&lookalike).unwrap();
        assert!(check_git(&git(log, Some(&lookalike)), data.path()).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_link_inside_repos_that_points_out() {
        let (data, _) = data_dir();
        let link = data.path().join("repos/owner/escape");
        std::os::unix::fs::symlink(data.path().join("outside"), &link).unwrap();
        assert!(check_git(&git(GIT_ALLOWED[2], Some(&link)), data.path()).is_err());
    }

    /// The webview sends the lists in `packages/ai/src/repos.ts`; if they drift
    /// from GIT_ALLOWED, every research clone update is refused.
    #[test]
    fn matches_the_lists_the_webview_sends() {
        let ts = include_str!("../../../../packages/ai/src/repos.ts");
        let sent: Vec<Vec<&str>> = ["GIT_FETCH", "GIT_RESET", "GIT_HEAD"]
            .iter()
            .map(|name| {
                let start = ts.find(&format!("export const {name} = [")).unwrap_or_else(|| panic!("{name} not in repos.ts"));
                let rest = &ts[start..];
                let list = &rest[rest.find('[').unwrap() + 1..rest.find(']').unwrap()];
                list.split('\'').skip(1).step_by(2).collect()
            })
            .collect();
        let allowed: Vec<Vec<&str>> = GIT_ALLOWED.iter().map(|a| a.to_vec()).collect();
        assert_eq!(sent, allowed);
    }
}
