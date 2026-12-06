// The bridge between the panels and the app. The panels' page can do two things and no
// more: send a message to the app, and be told what to draw (or, while a video is being
// made, be handed the pictures to make it from).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stage', {
    send: (message) => ipcRenderer.send('stage', message),
    on: (what, draw) => {
        if (what === 'view' || what === 'ask' || what === 'film') ipcRenderer.on(what, (event, data) => draw(data));
    },
});
