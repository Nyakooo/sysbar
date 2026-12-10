# SysBar

[English](README.md)

SysBar 是开发中的 GNOME 顶栏系统监控工具，计划由 Rust 采集服务和 GNOME Shell 扩展通过用户会话 D-Bus 通信。软件不发送遥测数据，也不在后台发起网络请求。

**当前状态：**采集器、初版 D-Bus 服务、GNOME 扩展和基础设置正在开发。安装包和正式发布版本尚未完成，目前没有经过认证的 GNOME 或 Ubuntu 支持版本。

## 开发

在安装 Rust stable 的 Linux 上，`make check` 检查格式、运行 Clippy 和单元测试。`make test-dbus` 还需要 `dbus-run-session`、`gdbus` 和 GJS。`scripts/test-gnome.sh` 在隔离的无头 GNOME Shell 50 会话中测试扩展。`cargo run -- snapshot` 输出本机采样，`cargo run -- sensors` 列出可读取的风扇传感器。这些命令不会安装软件。

开发包和用户级安装方法见[安装指南](docs/INSTALLATION.md)，当前结构和已知缺口见[架构说明](docs/ARCHITECTURE.md)。项目使用 [MIT 许可证](LICENSE)。
