#!/usr/bin/env node
import {EDITOR_HELP, parseEditorArgs, startEditorServer} from '../src/editor.mjs';

try {
  const options = parseEditorArgs(process.argv.slice(2));
  if (options.help) {
    console.log(EDITOR_HELP);
  } else {
    const editor = await startEditorServer({
      port: options.port,
      host: options.host,
      renderer: options.renderer
    });
    console.log(`logitsmd editor running at ${editor.url}`);
    console.log('Press Ctrl+C to stop.');
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      editor.server.close(() => process.exit(0));
      // Do not hang on keep-alive connections when stopping the server.
      setTimeout(() => process.exit(0), 1000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
