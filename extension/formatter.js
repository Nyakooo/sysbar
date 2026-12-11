export function percent(value, decimals = 0) {
    return Number.isFinite(value) ? `${value.toFixed(decimals)}%` : '—';
}

export function bytes(value, binary = false, rate = false) {
    if (!Number.isFinite(value) || value < 0)
        return '—';
    const base = binary ? 1024 : 1000;
    const units = binary ? ['B', 'KiB', 'MiB', 'GiB', 'TiB'] : ['B', 'KB', 'MB', 'GB', 'TB'];
    let unit = 0;
    while (value >= base && unit < units.length - 1) {
        value /= base;
        unit++;
    }
    return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}${rate ? '/s' : ''}`;
}

export function panelRate(value, binary = false) {
    if (!Number.isFinite(value) || value < 0) return '—';
    const base = binary ? 1024 : 1000;
    const units = binary ? ['B', 'Ki', 'Mi', 'Gi', 'Ti'] : ['B', 'K', 'M', 'G', 'T'];
    let unit = 0;
    while (value >= base && unit < units.length - 1) { value /= base; unit++; }
    return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)}${units[unit]}`;
}

export function unpackSnapshot(variant) {
    const [values] = variant.deepUnpack();
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.deepUnpack()]));
}
