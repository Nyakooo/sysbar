# Compatibility

The target is Ubuntu 24.04–26.04 on amd64 and arm64, with GNOME Wayland. Only GNOME Shell 50 is declared in extension metadata. Its isolated headless Wayland session has exercised the panel, preferences and service reconnection; this is not a full certification of Ubuntu 26.04 or a substitute for a real user session.

GNOME 46–49, Ubuntu 24.04, arm64, real-session install and upgrade, sleep/resume, X11, fractional scaling and multiple monitors still require actual testing. Do not disable extension version validation to use an unverified version.

GPU collection is optional and disabled by default. AMD sysfs and NVIDIA NVML paths depend on drivers and hardware; Intel usage may be unavailable. The NVIDIA path checks runtime power state before loading NVML, but behavior on physical NVIDIA hardware is not yet verified.
