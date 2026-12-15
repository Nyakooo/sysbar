# SysBar

简体中文 | [English](README.en.md)

<img src="assets/logo.svg" alt="SysBar 图标" width="72" height="72">

SysBar 是一款 GNOME 顶栏系统监控工具。Rust 采集器读取 Linux 系统指标，并通过会话 D-Bus 将数据发送给 GNOME Shell 扩展。

> **开发状态**：当前仅声明支持 GNOME Shell 50，并已在隔离的 Wayland 会话中测试部分功能。其他 GNOME 版本、GPU 实机和长期稳定性仍待验证，详见[兼容性说明](docs/COMPATIBILITY.md)。

## 功能

- 在顶栏显示 CPU、内存、温度、网络速率和可用的风扇转速。
- 在下拉面板查看磁盘、Swap、电池、可选 GPU 指标和历史曲线。
- 调整显示内容、顶栏位置、采样周期、监控接口和省电策略。
- 在应用列表中打开 SysBar，配置登录启动，以及退出后重新打开。
- 检查 GitHub Releases 中的新版本，并提供适合本机架构的更新包下载。

无法读取的传感器会隐藏或显示为不可用。手动同时选择 VPN 和底层网卡时，同一流量可能被重复计数。

## 安装

### 一键安装

从 GitHub 的最新正式 Release 下载适合本机架构的 DEB，校验 SHA256 后安装：

```sh
curl -fsSL https://raw.githubusercontent.com/Nyakooo/sysbar/master/scripts/install.sh | bash
```

脚本需要 `curl`、Python 3 和管理员权限。安装后按照提示注销并重新登录。需要已发布包含 DEB 和 `SHA256SUMS` 的正式 Release。

### 手动安装

在已安装构建依赖的环境中生成并安装本地 DEB：

```sh
make check
make package
sudo apt install ./dist/sysbar_0.3.2_amd64.deb
```

示例包适用于 amd64；其他架构请使用对应的包。安装后，在自己的 GNOME 用户会话中启用扩展：

```sh
gnome-extensions enable sysbar@nyaco.cn
```

如果 GNOME 提示找不到扩展，先注销并重新登录，再执行启用命令。源码安装、更新和卸载方法见[安装指南](docs/INSTALLATION.md)。

## 更新与隐私

SysBar 不发送遥测数据。扩展默认在每次启动时检查一次 GitHub Releases，可在设置中关闭，也可在“关于”页面手动检查。

系统级安装发现新版本后，可下载匹配架构的 DEB 并根据 Release 的 `SHA256SUMS` 校验，然后在系统软件安装器中完成安装。下载时显示进度；更新后注销并重新登录，以加载新版扩展。用户级安装可从发布页面手动更新。

## 开发与诊断

```sh
make test-dbus     # 测试 D-Bus 服务
make test-gnome    # 测试隔离的 GNOME Shell 会话
sysbar doctor      # 查看环境和服务状态
sysbar sensors     # 列出可用传感器
sysbar interfaces  # 列出网络接口
```

`make benchmark` 单独测量采集器。`make benchmark-gnome` 在隔离的 GNOME Shell 中测量空闲、每秒刷新和打开历史面板时的资源占用，生成 `dist/benchmark-gnome.md`。长期性能验收尚未完成。更多信息见[开发说明](docs/DEVELOPMENT.md)、[架构](docs/ARCHITECTURE.md)和[性能说明](docs/PERFORMANCE.md)。

## 许可证

[MIT License](LICENSE)
