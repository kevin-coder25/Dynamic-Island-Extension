import {singleLine} from '../utils/Validation.js';

const CHARGING = [1, 4, 5]; // UPower: charging, fully charged, pending charge.

export function batteryData(present, percentage, state) {
    if (present !== true || !Number.isFinite(percentage)) return null;
    const percent = Math.max(0, Math.min(100, Math.round(percentage)));
    const charging = CHARGING.includes(state);
    const level = Math.round(percent / 10) * 10;
    return {percent, charging, icon: percent >= 95 && charging ? 'battery-level-100-charged-symbolic'
        : `battery-level-${level}${charging ? '-charging' : ''}-symbolic`};
}

export function networkData(id, type) {
    const wireless = type === '802-11-wireless';
    if (typeof type !== 'string' || !type) return {name: 'Offline', icon: 'network-offline-symbolic'};
    return {name: singleLine(id, 40) || 'Connected',
        icon: wireless ? 'network-wireless-signal-excellent-symbolic'
            : type === 'vpn' || type === 'wireguard' ? 'network-vpn-symbolic' : 'network-wired-symbolic'};
}
