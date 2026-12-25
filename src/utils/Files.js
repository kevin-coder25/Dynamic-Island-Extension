import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

/** Await one Gio *_async/*_finish pair without globally promisifying Shell classes. */
export function operation(object, method, ...args) {
    return new Promise((resolve, reject) => object[`${method}_async`](...args, (source, result) => {
        try { resolve(source[`${method}_finish`](result)); } catch (error) { reject(error); }
    }));
}

/** Read at most `count` bytes. A negative offset counts back from the end of the file. */
export async function readText(path, {offset = 0, count = 65536, cancel = null} = {}) {
    const stream = await operation(Gio.File.new_for_path(path), 'read', GLib.PRIORITY_LOW, cancel);
    try {
        if (offset < 0) {
            const info = await operation(stream, 'query_info', 'standard::size', GLib.PRIORITY_LOW, cancel);
            stream.seek(Math.max(0, info.get_size() + offset), GLib.SeekType.SET, cancel);
        }
        const chunks = [];
        let total = 0;
        while (total < count) {
            const bytes = (await operation(stream, 'read_bytes', count - total, GLib.PRIORITY_LOW, cancel)).toArray();
            if (!bytes.length) break;
            chunks.push(bytes);
            total += bytes.length;
        }
        const data = new Uint8Array(total);
        let position = 0;
        for (const bytes of chunks) { data.set(bytes, position); position += bytes.length; }
        return new TextDecoder().decode(data);
    } finally {
        stream.close_async(GLib.PRIORITY_LOW, null, null);
    }
}

/** Newest regular files with the suffix; symlinks are not followed. Missing folder: empty. */
export async function listFiles(directory, suffix, limit, cancel = null) {
    const found = [];
    let entries;
    try {
        entries = await operation(Gio.File.new_for_path(directory), 'enumerate_children',
            'standard::name,standard::type,time::modified', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            GLib.PRIORITY_LOW, cancel);
    } catch (error) {
        if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) return found;
        throw error;
    }
    for (;;) {
        const batch = await operation(entries, 'next_files', 64, GLib.PRIORITY_LOW, cancel);
        if (!batch.length) break;
        for (const info of batch) {
            if (info.get_file_type() === Gio.FileType.REGULAR && info.get_name().endsWith(suffix)) {
                found.push({path: `${directory}/${info.get_name()}`,
                    modified: info.get_attribute_uint64('time::modified') * 1000});
            }
        }
    }
    entries.close_async(GLib.PRIORITY_LOW, null, null);
    return found.sort((a, b) => b.modified - a.modified).slice(0, limit);
}
