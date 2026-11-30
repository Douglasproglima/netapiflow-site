import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
const PACKAGE_COMMAND = /^dotnet add package [A-Za-z0-9.]+$/;
const BUILDER_LINE = /^var builder = WebApplication\.CreateBuilder\(args\);$/m;
const APP_LINE = /^var app = builder\.Build\(\);$/m;

export function codeOfBlock(html, id) {
  const block = html.match(new RegExp(`<pre id="${id}">([\\s\\S]*?)</pre>`));
  if (block === null) {
    throw new Error(`The page has no block with the id "${id}".`);
  }

  return block[1]
    .replace(/\r\n/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity]);
}

export function packageCommands(html) {
  const commands = codeOfBlock(html, 'quick-start-packages')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const refused = commands.filter((command) => !PACKAGE_COMMAND.test(command));
  if (refused.length > 0) {
    throw new Error(`The packages block must hold only "dotnet add package <id>" lines, and has: ${refused.join(' | ')}`);
  }

  if (commands.some((command) => /--version|\s-v\s/.test(command))) {
    throw new Error('The packages block names a version. The quick start installs the latest, with no version.');
  }

  return commands;
}

export function programFor(html, framework, generatedProgram) {
  const pasted = codeOfBlock(html, 'quick-start-program');
  if (framework !== 'net8.0') {
    return `${pasted.trimEnd()}\n`;
  }

  return mergeIntoTheTemplateOfNet8(pasted, codeOfBlock(html, 'quick-start-net8').trim(), generatedProgram);
}

function mergeIntoTheTemplateOfNet8(pastedForNet10, addNetApiFlowForNet8, generatedProgram) {
  const lines = pastedForNet10.split('\n');
  const usings = lines.filter((line) => line.startsWith('using NetApiFlow'));
  const services = lines
    .filter((line) => line.startsWith('builder.Services.') && !line.includes('OpenApi'))
    .map((line) => (line.startsWith('builder.Services.AddNetApiFlow(') ? addNetApiFlowForNet8 : line));
  const afterBuild = lines.filter((line) => line.startsWith('app.') && line.includes('NetApiFlow'));
  if (usings.length === 0 || services.length === 0 || afterBuild.length === 0) {
    throw new Error('The .NET 10 block has no using, no service line or no app line of NetApiFlow to carry to .NET 8.');
  }

  let merged = insertAfter(generatedProgram, BUILDER_LINE, services, 'var builder = WebApplication.CreateBuilder(args);');
  merged = insertAfter(merged, APP_LINE, afterBuild, 'var app = builder.Build();');
  return `${usings.join('\n')}\n\n${merged}`;
}

function insertAfter(program, anchor, lines, anchorText) {
  if (!anchor.test(program)) {
    throw new Error(`The template of dotnet new webapi has no line "${anchorText}" to paste the code after.`);
  }

  return program.replace(anchor, (found) => `${found}\n${lines.join('\n')}`);
}

async function main(argumentList) {
  const [command, pagePath, ...rest] = argumentList;
  const html = await readFile(pagePath, 'utf8');

  if (command === 'packages') {
    console.log(packageCommands(html).join('\n'));
    return;
  }

  if (command === 'program') {
    const [framework, programPath] = rest;
    const generated = await readFile(programPath, 'utf8');
    await writeFile(programPath, programFor(html, framework, generated));
    return;
  }

  throw new Error('Use: quick-start.mjs packages <page.html>, or quick-start.mjs program <page.html> <net8.0|net10.0> <Program.cs>.');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`::error title=The quick start check could not read the page::${error.message}`);
    process.exit(1);
  });
}
