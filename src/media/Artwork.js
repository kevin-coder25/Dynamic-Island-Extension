import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const MAX_BYTES = 1024 * 1024;
const ATTRS = 'standard::type,standard::size,standard::is-symlink,unix::uid,unix::device,unix::inode';
function operation(object, method, args) {
    return new Promise((resolve, reject) => object[`${method}_async`](...args, (source, result) => {
        try { resolve(source[`${method}_finish`](result)); } catch (error) { reject(error); }
    }));
}
export function artworkPath(uri, cacheRoot = GLib.get_user_cache_dir()) {
    if (typeof uri !== 'string' || uri.length > 4096 || !uri.startsWith('file:///') || /[\x00-\x1f\x7f]/.test(uri)) return null;
    try {
        const [path, host] = GLib.filename_from_uri(uri);
        const root = GLib.canonicalize_filename(cacheRoot, null);
        const canonical = GLib.canonicalize_filename(path, null);
        if (host || !canonical.startsWith(`${root}/`)) return null;
        const parts = canonical.slice(root.length + 1).split('/');
        if (parts.length > 16) return null;
        return {path: canonical, root, parts};
    } catch { return null; }
}
export function boundedPng(bytes) {
    if (bytes.length < 33 || bytes.length > MAX_BYTES) return false;
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (!signature.every((value, i) => bytes[i] === value) ||
        bytes[8] !== 0 || bytes[9] !== 0 || bytes[10] !== 0 || bytes[11] !== 13 || String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return false;
    const u32 = i => (bytes[i] * 16777216 + bytes[i + 1] * 65536 + bytes[i + 2] * 256 + bytes[i + 3]);
    const width = u32(16), height = u32(20);
    return width > 0 && height > 0 && width <= 1024 && height <= 1024;
}

/** Only bounded PNGs from the user's cache. No network, SVG, or file icon bypass. */
export async function loadArtwork(uri, cancel) {
    const location = artworkPath(uri);
    if (!location) return null;
    let stream = null;
    try {
        let path = location.root;
        let before;
        for (const [index, part] of ['', ...location.parts].entries()) {
            if (part) path += `/${part}`;
            before = await operation(Gio.File.new_for_path(path), 'query_info',
                [ATTRS, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, cancel]);
            if (before.get_is_symlink()) return null;
            if (index < location.parts.length && before.get_file_type() !== Gio.FileType.DIRECTORY) return null;
        }
        const uid = new Gio.Credentials().get_unix_user();
        if (before.get_file_type() !== Gio.FileType.REGULAR || before.get_size() > MAX_BYTES ||
            before.get_attribute_uint32('unix::uid') !== uid) return null;
        stream = await operation(Gio.File.new_for_path(location.path), 'read', [GLib.PRIORITY_DEFAULT, cancel]);
        const opened = await operation(stream, 'query_info', [ATTRS, GLib.PRIORITY_DEFAULT, cancel]);
        if (opened.get_file_type() !== Gio.FileType.REGULAR || opened.get_size() > MAX_BYTES ||
            opened.get_attribute_uint32('unix::uid') !== uid ||
            opened.get_attribute_uint64('unix::inode') !== before.get_attribute_uint64('unix::inode') ||
            opened.get_attribute_uint32('unix::device') !== before.get_attribute_uint32('unix::device')) return null;
        const chunks = [];
        let total = 0;
        while (total <= MAX_BYTES) {
            const chunk = await operation(stream, 'read_bytes', [Math.min(65536, MAX_BYTES + 1 - total), GLib.PRIORITY_DEFAULT, cancel]);
            const bytes = chunk.toArray();
            if (bytes.length === 0) break;
            chunks.push(bytes);
            total += bytes.length;
        }
        if (total > MAX_BYTES) return null;
        const data = new Uint8Array(total);
        let position = 0;
        for (const bytes of chunks) { data.set(bytes, position); position += bytes.length; }
        return boundedPng(data) ? new Gio.BytesIcon({bytes: new GLib.Bytes(data)}) : null;
    } catch { return null; }
    finally {
        if (stream) {
            try { await operation(stream, 'close', [GLib.PRIORITY_DEFAULT, null]); } catch { /* already closed */ }
        }
    }
}
