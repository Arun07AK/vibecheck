const fs = require('fs');
const path = require('path');
const { maskSecrets } = require('./secretScanner');

// Known hallucinated/non-existent packages that AI often suggests
const HALLUCINATED_PACKAGES = new Set([
  'weather-api-pro-v3', 'react-native-advanced-charts', 'express-auth-middleware',
  'mongo-easy-connect', 'ai-text-analyzer', 'smart-form-validator',
  'auto-api-generator', 'react-3d-charts', 'node-ml-toolkit',
  'easy-blockchain', 'quantum-css', 'neural-router', 'auto-test-gen',
  'react-native-ar-kit', 'serverless-ai-deploy', 'crypto-utils-pro',
  'ml-image-processor', 'auto-graphql-gen', 'smart-cache-manager',
  'ai-code-reviewer', 'deep-search-engine',
]);

const OSV_TIMEOUT_MS = 10000;

// Returns the known vulnerabilities of a package, or null when OSV.dev did not answer.
async function checkOSV(packageName, version, ecosystem = 'npm') {
  try {
    const response = await fetch('https://api.osv.dev/v1/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(OSV_TIMEOUT_MS),
      body: JSON.stringify({
        package: { name: packageName, ecosystem },
        version: version?.replace(/[\^~>=<]/g, '') || undefined,
      }),
    });
    if (response.status >= 500 || response.status === 429) return null;
    const data = await response.json();
    return data.vulns || [];
  } catch {
    return null;
  }
}

// Returns { name, version } for a requirements.txt line, or null for options, URLs and paths.
function parseRequirement(line) {
  const spec = line.replace(/(^|\s)#.*$/, '').split(';')[0].replace(/\s+/g, '');
  const match = spec.match(/^([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?(?:(?:[=~]==?|[<>]=?)([\w.+!-]+).*|!=.*)?$/);
  return match && { name: match[1], version: match[2] };
}

// False for links, which can point outside the scanned folder.
function isRegularFile(filePath) {
  return Boolean(fs.lstatSync(filePath, { throwIfNoEntry: false })?.isFile());
}

async function scan(repoPath) {
  const issues = [];
  let lookups = 0;
  let unanswered = 0;

  async function findVulnerabilities(name, version, ecosystem) {
    lookups++;
    const vulns = await checkOSV(name, version, ecosystem);
    if (!vulns) unanswered++;
    return (vulns || []).slice(0, 3);
  }

  // Check package.json
  const pkgPath = path.join(repoPath, 'package.json');
  if (isRegularFile(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      const allDeps = {
        ...pkg.dependencies,
        ...pkg.devDependencies,
      };

      const checks = Object.entries(allDeps || {}).map(async ([name, version]) => {
        const codeSnippet = maskSecrets(`"${name}": "${version}"`); // a version can be a git address with a token
        // Check for hallucinated packages
        if (HALLUCINATED_PACKAGES.has(name)) {
          issues.push({
            scanner: 'dependencies',
            severity: 'CRITICAL',
            title: `Hallucinated Package: ${name}`,
            description: `The package "${name}" does not exist on npm. This is likely an AI hallucination — the LLM invented a package name that sounds useful but doesn't exist. Installing it could lead to a supply chain attack (slopsquatting).`,
            filePath: 'package.json',
            lineNumber: null,
            codeSnippet,
            fixSuggestion: `Remove "${name}" from package.json. Search npm for a real package that provides this functionality. Verify the package exists before adding it.`,
          });
          return;
        }

        // Check OSV for known vulnerabilities
        for (const vuln of await findVulnerabilities(name, version)) {
          const severity = vuln.database_specific?.severity || 'HIGH';
          issues.push({
            scanner: 'dependencies',
            severity: severity === 'CRITICAL' ? 'CRITICAL' : severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
            title: `Vulnerable Dependency: ${name} (${vuln.id})`,
            description: vuln.summary || maskSecrets(`Known vulnerability in ${name}@${version}`),
            filePath: 'package.json',
            lineNumber: null,
            codeSnippet,
            fixSuggestion: `Update ${name} to the latest patched version. Run: npm audit fix or npm update ${name}`,
          });
        }
      });

      await Promise.all(checks);
    } catch { /* ignore parse errors */ }
  }

  // Check requirements.txt
  const reqPath = path.join(repoPath, 'requirements.txt');
  if (isRegularFile(reqPath)) {
    try {
      const content = fs.readFileSync(reqPath, 'utf-8');
      const lines = content.split('\n');

      const found = await Promise.all(lines.map(async (line, i) => {
        const requirement = parseRequirement(line);
        if (!requirement) return [];

        const { name, version } = requirement;
        const vulns = await findVulnerabilities(name, version, 'PyPI');
        return vulns.map((vuln) => ({
          scanner: 'dependencies',
          severity: 'HIGH',
          title: `Vulnerable Dependency: ${name} (${vuln.id})`,
          description: vuln.summary || `Known vulnerability in ${name}`,
          filePath: 'requirements.txt',
          lineNumber: i + 1,
          codeSnippet: maskSecrets(line.trim()),
          fixSuggestion: `Update ${name} to the latest patched version.`,
        }));
      }));
      issues.push(...found.flat());
    } catch { /* ignore */ }
  }

  if (unanswered > 0) {
    issues.push({
      scanner: 'dependencies',
      severity: 'LOW',
      title: unanswered === lookups ? 'Dependency Check Could Not Run' : 'Dependency Check Incomplete',
      description: `OSV.dev, the vulnerability database, did not answer for ${unanswered} of ${lookups} packages. Known vulnerabilities in them are missing from this report.`,
      filePath: null,
      lineNumber: null,
      codeSnippet: null,
      fixSuggestion: 'Check that this machine can reach https://api.osv.dev, then scan again.',
      isNotice: true, // about the scan, not about the code
    });
  }

  return issues;
}

module.exports = { scan };
