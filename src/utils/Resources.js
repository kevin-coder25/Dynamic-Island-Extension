/** Own teardown in reverse setup order, including partially completed setup. */
export class Resources {
    constructor(reportError = () => {}) {
        this._cleanup = [];
        this._reportError = reportError;
    }

    add(cleanup) {
        this._cleanup.push(cleanup);
    }

    connect(object, signal, callback) {
        const id = object.connect(signal, callback);
        this.add(() => object.disconnect(id));
        return id;
    }

    destroy() {
        const cleanup = this._cleanup.splice(0).reverse();
        for (const release of cleanup) {
            try {
                release();
            } catch {
                // Never log object contents or stop releasing other resources.
                this._reportError('resource-release-failed');
            }
        }
    }
}
