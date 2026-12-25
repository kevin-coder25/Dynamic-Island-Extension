/** Untrusted desktop text is bounded and displayed literally, never as markup. */
export function plainText(value, limit = 600) {
    if (typeof value !== 'string')
        return '';
    return value.slice(0, limit).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
}

export function themedIconName(names) {
    if (!Array.isArray(names))
        return 'dialog-information-symbolic';
    return names.find(name => typeof name === 'string' &&
        /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(name)) ?? 'dialog-information-symbolic';
}

export function singleLine(value, limit) {
    return plainText(value, limit).replace(/\s+/g, ' ');
}
