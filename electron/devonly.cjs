/* Test-only switches (fake GitHub, local test websites, fake bookmark folder) work only when PromptJar runs from its
 * source files. The installed app ignores them, so nothing set on the computer can turn off a safety check.
 * Plain Node (the unit tests) counts as source too. */
let packaged = false;
try { const e = require('electron'); packaged = !!(e && e.app && e.app.isPackaged); } catch (e) { /* plain Node */ }

/* the variable's value in a source run, '' in the installed app */
const devEnv = name => (packaged ? '' : process.env[name] || '');

module.exports = { devEnv };
