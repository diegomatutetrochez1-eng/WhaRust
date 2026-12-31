#[test]
fn offline_bundler_has_no_release_credentials() {
    let workflow = include_str!("../../.github/workflows/release.yml");
    let (_, build) = workflow.split_once("\n  build:").unwrap();
    let (build, _) = build.split_once("\n  publish:").unwrap();
    let mut steps = build.split("\n      - ");
    let job = steps.next().unwrap();
    let checkout = steps
        .clone()
        .find(|s| s.starts_with("uses: actions/checkout@"))
        .unwrap();
    let bundle = steps
        .find(|s| s.contains("tauri.offline.conf.json"))
        .unwrap();

    for scope in [job, bundle] {
        assert!(!scope.contains("GH_TOKEN"));
        assert!(!scope.contains("GITHUB_TOKEN"));
        assert!(!scope.contains("github.token"));
    }
    // checkout v4 otherwise leaves the job's token in the local Git config.
    assert!(checkout.contains("persist-credentials: false"));
}

/// Pushing a tag must build and publish both Windows installer formats.
#[test]
fn tag_push_publishes_msi_and_nsis_installers() {
    let workflow = include_str!("../../.github/workflows/release.yml").replace("\r\n", "\n");
    assert!(workflow.contains("  push:\n    tags: [\"v*\"]"));
    let (_, publish) = workflow.split_once("\n  publish:").unwrap();
    assert!(publish.contains("needs: [prepare, build]"));
    for asset in ["'*_x64-setup.exe'", "'*_x64_en-US.msi'"] {
        assert!(publish.contains(asset), "{asset} is not required");
    }
    let config = include_str!("../tauri.conf.json");
    for target in ["\"nsis\"", "\"msi\""] {
        assert!(config.contains(target), "{target} is not bundled");
    }
}
