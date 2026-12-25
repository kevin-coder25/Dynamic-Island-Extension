import {singleLine} from '../utils/Validation.js';

function unpack(value) {
    return value && typeof value.deep_unpack === 'function' ? value.deep_unpack() : value;
}
export function mediaData(get, identity) {
    const metadata = unpack(get('Metadata'));
    const field = key => metadata && typeof metadata === 'object' ? unpack(metadata[key]) : null;
    const artists = field('xesam:artist');
    const status = unpack(get('PlaybackStatus'));
    const art = field('mpris:artUrl');
    const control = unpack(get('CanControl')) === true;
    return {
        player: singleLine(identity, 80) || 'Media player',
        title: singleLine(field('xesam:title'), 160) || 'Unknown track',
        artist: Array.isArray(artists) ? artists.slice(0, 3).map(a => singleLine(a, 80)).filter(Boolean).join(', ') : '',
        status: ['Playing', 'Paused', 'Stopped'].includes(status) ? status : 'Unknown',
        artUri: typeof art === 'string' && art.length <= 4096 ? art : '',
        canPlay: control && unpack(get('CanPlay')) === true,
        canPause: control && unpack(get('CanPause')) === true,
        canNext: control && unpack(get('CanGoNext')) === true,
        canPrevious: control && unpack(get('CanGoPrevious')) === true,
    };
}

export function transportMethod(data, action) {
    if (!data || data.busy)
        return null;
    if (action === 'toggle')
        return data.status === 'Playing' ? (data.canPause ? 'Pause' : null) : (data.canPlay ? 'Play' : null);
    if (action === 'next' && data.canNext) return 'Next';
    if (action === 'previous' && data.canPrevious) return 'Previous';
    return null;
}
