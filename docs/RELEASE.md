# Release process

Before a release, check the current code, metadata, documentation and installation behavior. Record untested environments and unfinished performance acceptance in the release notes.

The release workflow is configured for version tags and builds on native Ubuntu 24.04 amd64 and arm64 runners, checks package architecture, and produces checksums. Do not create a version tag merely to test it. A tag must match the version in `Cargo.toml`. A workflow started by a tag is pending until the user checks its result.
