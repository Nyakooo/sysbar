.PHONY: build test check test-dbus test-gnome test-package test-user-install install uninstall package benchmark benchmark-gnome

build:
	cargo build --release --locked

test:
	cargo test --locked

check:
	./scripts/check-extension.sh
	python3 tests/test-updates.py
	python3 tests/test-benchmark.py
	python3 tests/test-installer.py
	cargo fmt --check
	cargo clippy --locked --all-targets -- -D warnings
	cargo test --locked

test-dbus:
	./scripts/test-dbus.sh

test-gnome:
	./scripts/test-gnome.sh

package: build
	./scripts/package.sh

install: build
	./scripts/user_install.py install

uninstall:
	./scripts/user_install.py uninstall

test-package:
	./scripts/test-package.sh

test-user-install:
	./scripts/test-user-install.sh

benchmark: build
	./scripts/benchmark.py

benchmark-gnome: build
	python3 scripts/benchmark_gnome.py $(BENCH_ARGS)
