.PHONY: build test check test-dbus

build:
	cargo build --release --locked

test:
	cargo test --locked

check:
	cargo fmt --check
	cargo clippy --locked --all-targets -- -D warnings
	cargo test --locked

test-dbus:
	./scripts/test-dbus.sh
