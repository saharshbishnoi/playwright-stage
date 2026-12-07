// A tiny website for the tests to record and play: the pages in test/site.
import { readFile } from 'node:fs/promises';
import http from 'node:http';

export async function startSite() {
    const server = http.createServer(async (request, response) => {
        // An answer that takes its time, for a page that is not ready until it has it.
        if (request.url.startsWith('/slow')) return setTimeout(() => response.end('{}'), 700);
        const name = ['/about.html', '/signin.html', '/busy.html', '/frame.html'].includes(request.url) ? request.url.slice(1) : 'index.html';
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end(await readFile(new URL(`./site/${name}`, import.meta.url)));
    });
    await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
    return {
        url: `http://127.0.0.1:${server.address().port}/`,
        close: () => { server.closeAllConnections(); server.close(); },
    };
}
