// The bridge between the panels and the app. The panels' page can do two things and no
// more: send a message to the app, and be told what to draw.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stage', {
    send: (message) => ipcRenderer.send('stage', message),
    on: (what, draw) => {
        if (what === 'view' || what === 'ask') ipcRenderer.on(what, (event, data) => draw(data));
    },
});
