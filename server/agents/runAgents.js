const fs = require('fs');
const path = require('path');

let Anthropic;
try {
  Anthropic = require('@anthropic-ai/sdk');
} catch { Anthropic = null; }

const AGENTS = [
  {
    name: 'Security Auditor',
    icon: '🛡️',
    domain: 'security',
    prompt: (context) => `You are a senior security engineer auditing a vibe-coded (AI-generated) codebase.

SCAN RESULTS:
${context.issuesSummary}

SOURCE FILES:
${context.fileList}

Analyze the security posture of this project. Focus on:
1. Authentication & authorization flaws
2. Input validation gaps
3. Secrets management
4. Dependency vulnerabilities
5. OWASP Top 10 risks

Generate a COPY-PASTE PROMPT that the developer can give to their AI coding assistant (Cursor, Copilot, etc.) to fix all security issues. The prompt should be specific, actionable, and reference exact files.

Format:
## Security Assessment
[2-3 sentence summary]

## Risk Level: [CRITICAL/HIGH/MEDIUM/LOW]

## Copy-Paste Fix Prompt
\`\`\`
[The prompt the developer should paste into their AI assistant]
\`\`\`

## Top 3 Priorities
1. ...
2. ...
3. ...`,
  },
  {
    name: 'UX Reviewer',
    icon: '🎨',
    domain: 'ux',
    prompt: (context) => `You are a UX expert reviewing a vibe-coded web application.

PROJECT FILES:
${context.fileList}

CODE SMELLS FOUND:
${context.issuesSummary}

Analyze the UX quality. Focus on:
1. Error handling UX (empty catch blocks = silent failures for users)
2. Loading states and feedback
3. Form validation and user guidance
4. Accessibility basics (semantic HTML, labels, ARIA)
5. Mobile responsiveness indicators

Generate a COPY-PASTE PROMPT for the developer's AI assistant to fix UX issues.

Format:
## UX Assessment
[2-3 sentence summary]

## Copy-Paste Fix Prompt
\`\`\`
[The prompt]
\`\`\`

## Top 3 UX Fixes
1. ...
2. ...
3. ...`,
  },
  {
    name: 'Performance Analyst',
    icon: '⚡',
    domain: 'performance',
    prompt: (context) => `You are a performance engineer analyzing a vibe-coded codebase.

PROJECT FILES:
${context.fileList}

ISSUES FOUND:
${context.issuesSummary}

Analyze performance. Focus on:
1. Synchronous I/O in server code (blocking event loop)
2. Missing caching strategies
3. N+1 query patterns
4. Large bundle / unnecessary dependencies
5. Missing compression, lazy loading

Generate a COPY-PASTE PROMPT for the developer's AI assistant.

Format:
## Performance Assessment
[2-3 sentence summary]

## Copy-Paste Fix Prompt
\`\`\`
[The prompt]
\`\`\`

## Top 3 Performance Wins
1. ...
2. ...
3. ...`,
  },
  {
    name: 'Scalability Architect',
    icon: '📐',
    domain: 'scalability',
    prompt: (context) => `You are a systems architect reviewing a vibe-coded app for scalability.

PROJECT FILES:
${context.fileList}

ISSUES FOUND:
${context.issuesSummary}

Analyze scalability. Focus on:
1. Stateless design (or lack thereof)
2. Database design and query patterns
3. API design and rate limiting
4. Hardcoded configurations (localhost, file paths)
5. Horizontal scaling readiness

Generate a COPY-PASTE PROMPT for the developer's AI assistant.

Format:
## Scalability Assessment
[2-3 sentence summary]

## Copy-Paste Fix Prompt
\`\`\`
[The prompt]
\`\`\`

## Top 3 Scalability Improvements
1. ...
2. ...
3. ...`,
  },
  {
    name: 'Production Readiness',
    icon: '🚀',
    domain: 'production',
    prompt: (context) => `You are a DevOps/SRE engineer assessing production readiness of a vibe-coded app.

PROJECT FILES:
${context.fileList}

ISSUES FOUND:
${context.issuesSummary}

Assess production readiness. Focus on:
1. Environment configuration (hardcoded values, missing .env)
2. Error handling and logging
3. Health checks and monitoring hooks
4. CI/CD readiness
5. Docker/deployment configuration
6. Security headers and CORS

Generate a COPY-PASTE PROMPT for the developer's AI assistant.

Format:
## Production Readiness Assessment
[2-3 sentence summary]

## Readiness Level: [NOT READY / NEEDS WORK / ALMOST READY / READY]

## Copy-Paste Fix Prompt
\`\`\`
[The prompt]
\`\`\`

## Pre-Launch Checklist
- [ ] ...
- [ ] ...
- [ ] ...`,
  },
];

function getFileList(repoPath) {
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', 'venv']);
  const files = [];
  function walk(dir, depth = 0) {
    if (depth > 4) return;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (SKIP.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        const rel = path.relative(repoPath, full);
        if (entry.isDirectory()) { files.push(rel + '/'); walk(full, depth + 1); }
        else files.push(rel);
      }
    } catch {}
  }
  walk(repoPath);
  return files.slice(0, 50).join('\n');
}

// The summary goes into five prompts, so very long lists are cut to the most severe issues.
const MAX_ISSUES_IN_PROMPT = 250;
const SEVERITY_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

function summarizeIssues(issues) {
  const kept = issues.length <= MAX_ISSUES_IN_PROMPT ? issues : [...issues]
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
    .slice(0, MAX_ISSUES_IN_PROMPT);
  const lines = kept.map(i => `[${i.severity}] ${i.title} — ${i.filePath || 'N/A'}:${i.lineNumber || '?'} — ${i.description}`);
  if (kept.length < issues.length) lines.push(`...and ${issues.length - kept.length} more issues of equal or lower severity`);
  return lines.join('\n');
}

// Clones are deleted a few minutes after the scan. The files with findings are still known then.
function listFilesWithIssues(issues) {
  const files = [...new Set(issues.map(i => i.filePath).filter(Boolean))].slice(0, 50);
  return ['(only the files with findings are known)', ...files].join('\n');
}

function buildContext(repoPath, scanResults) {
  const issues = scanResults.issues || [];
  return { fileList: getFileList(repoPath) || listFilesWithIssues(issues), issuesSummary: summarizeIssues(issues) };
}

// Shown when no AI answer is available. These texts are the same for every repo, so they must not claim to have found anything.
const TEMPLATES = {
  security: `## Security Checklist

## Copy-Paste Prompt
\`\`\`
Review my codebase for security issues. Specifically:
1. Move all hardcoded secrets to environment variables
2. Add input validation on all user-facing endpoints
3. Replace eval() with safe alternatives
4. Add proper CORS configuration
5. Sanitize all innerHTML assignments
\`\`\`

## Usual Priorities
1. No API keys or passwords in the code
2. No SQL injection or XSS
3. Input validation on all endpoints`,
  ux: `## UX Checklist

## Copy-Paste Prompt
\`\`\`
Improve error handling UX in my app:
1. Replace all empty catch blocks with user-friendly error messages
2. Add loading states to all async operations
3. Add form validation with clear error messages
4. Add a global error boundary component
\`\`\`

## Usual Priorities
1. Error messages instead of silent failures
2. Loading spinners during API calls
3. Input validation with inline feedback`,
  performance: `## Performance Checklist

## Copy-Paste Prompt
\`\`\`
Optimize my app's performance:
1. Replace all readFileSync/writeFileSync with async versions
2. Remove console.log statements or replace with a logger
3. Add response caching for repeated queries
4. Implement connection pooling for database
\`\`\`

## Usual Priorities
1. Async file I/O
2. A caching layer
3. No excessive logging`,
  scalability: `## Scalability Checklist

## Copy-Paste Prompt
\`\`\`
Make my app scalable:
1. Replace all hardcoded URLs with environment variables
2. Add a configuration management system
3. Make the app stateless (no in-memory state)
4. Add database connection pooling
\`\`\`

## Usual Priorities
1. All configuration outside the code
2. No hardcoded URLs
3. Horizontal scaling support`,
  production: `## Production Readiness Checklist

## Copy-Paste Prompt
\`\`\`
Prepare my app for production:
1. Move all secrets to environment variables
2. Add proper error handling and logging
3. Add a health check endpoint
4. Configure security headers (helmet)
5. Set up proper CORS
6. Add a Dockerfile
\`\`\`

## Pre-Launch Checklist
- [ ] All secrets in env vars
- [ ] Error handling on all routes
- [ ] Health check endpoint
- [ ] Security headers configured
- [ ] CORS restricted to known origins`,
};

function templateResult(agent, mode, reason) {
  return {
    name: agent.name,
    icon: agent.icon,
    domain: agent.domain,
    analysis: `GENERIC TEMPLATE, NOT A RESULT. ${reason}, so no AI has looked at this repo. The text below is the same for every repo.\n\n${TEMPLATES[agent.domain]}`,
    mode,
  };
}

async function runAgents(repoPath, scanResults) {
  const context = buildContext(repoPath, scanResults);
  const useAI = process.env.ANTHROPIC_API_KEY && Anthropic;

  if (!useAI) {
    return AGENTS.map(agent => templateResult(agent, 'template', 'No ANTHROPIC_API_KEY is set'));
  }

  const client = new Anthropic();

  const results = await Promise.all(
    AGENTS.map(async (agent) => {
      try {
        const response = await client.messages.create({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 1000,
          messages: [{ role: 'user', content: agent.prompt(context) }],
        });
        return {
          name: agent.name,
          icon: agent.icon,
          domain: agent.domain,
          analysis: response.content[0].text,
          mode: 'ai',
        };
      } catch (err) {
        return templateResult(agent, 'fallback', 'The request to the AI failed');
      }
    })
  );

  return results;
}

module.exports = { runAgents, summarizeIssues, buildContext };
