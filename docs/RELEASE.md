# Release process

Release preparation is not complete. Validate the current code, metadata, documentation, install and upgrade behavior, real GNOME sessions, architectures, and performance before making a release. Record untested cases accurately.

The release workflow is configured for version tags and builds on native Ubuntu 24.04 amd64 and arm64 runners, checks package architecture, and produces checksums. It has not been run yet. Do not create a version tag merely to test it. A tag must match the version in `Cargo.toml`. A workflow started by a tag is pending until the user checks its result.
