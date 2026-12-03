/* @capacitor/browser 7.0.5 — bundle UMD vendored (dist/plugin.js).
   Sin bundler en este proyecto, el JS del plugin no llega solo a la
   APK: este archivo lo copia 'npx cap sync android' (webDir: src) y
   app.js lo carga SOLO cuando window.Capacitor existe (app nativa).
   En web (Vercel) nunca se carga. Si el plugin no está registrado,
   app.js cae a window.open como hasta ahora. No editar a mano:
   para actualizar, copiar de nuevo node_modules/@capacitor/browser/dist/plugin.js.
   Se quitó la línea sourceMappingURL (el .map no se vendora). */
var capacitorBrowser = (function (exports, core) {
    'use strict';

    const Browser = core.registerPlugin('Browser', {
        web: () => Promise.resolve().then(function () { return web; }).then(m => new m.BrowserWeb()),
    });

    class BrowserWeb extends core.WebPlugin {
        constructor() {
            super();
            this._lastWindow = null;
        }
        async open(options) {
            this._lastWindow = window.open(options.url, options.windowName || '_blank');
        }
        async close() {
            return new Promise((resolve, reject) => {
                if (this._lastWindow != null) {
                    this._lastWindow.close();
                    this._lastWindow = null;
                    resolve();
                }
                else {
                    reject('No active window to close!');
                }
            });
        }
    }
    new BrowserWeb();

    var web = /*#__PURE__*/Object.freeze({
        __proto__: null,
        BrowserWeb: BrowserWeb
    });

    exports.Browser = Browser;

    return exports;

})({}, capacitorExports);
