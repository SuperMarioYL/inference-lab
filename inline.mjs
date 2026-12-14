// Double-clickable file for machines with no web server or network.
import { readFileSync, writeFileSync } from 'node:fs'
const read = (path) => readFileSync('dist/' + path, 'utf8')
const html = read('index.html')
  .replace(
    /<script[^>]+src="([^"]+)"[^>]*><\/script>/g,
    (_, url) => '<script type="module">' + read(url).replace(/<\/script/gi, '<\\/script') + '</script>',
  )
  .replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/g, (_, url) => '<style>' + read(url) + '</style>')
if (html.includes('<script src=') || !html.includes('<style>') || html.length < 100000)
  throw Error('Unexpected Vite output')
// A working dev preview is insufficient: the standalone artifact must
// contain the exact local GLB, including all buffers and the normal map.
const server = readFileSync('assets/server.glb')
if (!html.includes(server.toString('base64'))) throw Error('Missing embedded server model')
if (Buffer.byteLength(html) > 25 * 1024 * 1024) throw Error('Offline file exceeds 25 MiB')
writeFileSync('dist/inference-lab.html', html)
