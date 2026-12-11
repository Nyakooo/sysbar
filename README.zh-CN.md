# SysBar

[English](README.md)

![SysBar 标志](assets/logo.svg)

SysBar 是轻量的 GNOME 顶栏系统监控工具。Rust 采集器读取 Linux 内核接口，通过用户会话 D-Bus 将数据发送给 GNOME Shell 扩展。软件不发送遥测数据，也不在后台发起网络请求。

**开发状态：**SysBar 尚非稳定发布版。已在隔离的 GNOME Shell 50 Wayland 会话中测试部分流程；完整兼容性、GPU 实机、长期稳定性和性能验收仍待完成。扩展当前只声明 Shell 50。

顶栏可显示 CPU、内存、温度、网络和风扇转速。下拉面板包含磁盘、Swap、电池、可选 GPU 数据及内存中的历史图表。设置可调整显示模块、监控开关、网卡、挂载点、采样周期和省电策略。无法读取的传感器会隐藏或显示不可用。

## 构建和安装

```sh
make check
make package
sudo apt install ./dist/sysbar_0.2.0_amd64.deb
# 安装后在自己的 GNOME 用户会话中运行：
gnome-extensions enable sysbar@nyaco.cn
```

请选择与机器架构匹配的软件包。当前包为开发构建，用户级安装、升级和卸载见[安装指南](docs/INSTALLATION.md)。Wayland 下如未发现扩展，请注销后重新登录。手动同时选择 VPN 和其底层网络接口时，同一流量可能被重复计数。

`make test-dbus` 在隔离总线上测试服务，`make test-gnome` 在隔离的无头 Shell 会话中测试界面。`make benchmark` 仅记录核心进程，未包含 GNOME Shell 的额外开销。诊断命令包括 `sysbar status`、`sysbar doctor`、`sysbar sensors`、`sysbar interfaces` 和 `sysbar snapshot --json`。

更多信息见[架构](docs/ARCHITECTURE.md)、[兼容性](docs/COMPATIBILITY.md)、[性能](docs/PERFORMANCE.md)和[开发说明](docs/DEVELOPMENT.md)。项目使用 [MIT 许可证](LICENSE)。
