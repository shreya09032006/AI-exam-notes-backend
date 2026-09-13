/**
 * Lightweight Mermaid syntax validator.
 *
 * We don't run a real headless browser on the server (too heavy for this
 * project), so this does structural/heuristic checks that catch the most
 * common ways Gemini breaks Mermaid syntax:
 *   - wrong/missing diagram declaration
 *   - unbalanced brackets/parens/braces
 *   - raw double quotes or colons inside node labels (breaks the parser)
 *   - empty syntax
 *
 * It's not a full parser, but combined with the frontend's own mermaid.render()
 * try/catch fallback, this two-layer defense makes broken diagrams rare
 * instead of eliminating them completely (which would need a browser).
 */

const ALLOWED_DECLARATIONS = [
  /^graph\s+(TD|TB|LR|RL|BT)/i,
  /^flowchart\s+(TD|TB|LR|RL|BT)/i,
  /^sequenceDiagram/i,
];

function isBalanced(str) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const closing = new Set(Object.values(pairs));
  const stack = [];

  for (const ch of str) {
    if (pairs[ch]) {
      stack.push(pairs[ch]);
    } else if (closing.has(ch)) {
      if (stack.pop() !== ch) return false;
    }
  }
  return stack.length === 0;
}

function validateMermaidSyntax(syntax) {
  if (!syntax || typeof syntax !== 'string' || !syntax.trim()) {
    return { valid: false, error: 'Empty diagram syntax' };
  }

  const trimmed = syntax.trim();
  const firstLine = trimmed.split('\n')[0].trim();

  const hasValidDeclaration = ALLOWED_DECLARATIONS.some((re) => re.test(firstLine));
  if (!hasValidDeclaration) {
    return {
      valid: false,
      error: `Diagram must start with one of: graph TD/LR, flowchart TD/LR, or sequenceDiagram. Got: "${firstLine}"`,
    };
  }

  if (!isBalanced(trimmed)) {
    return { valid: false, error: 'Unbalanced brackets/parentheses/braces in diagram syntax' };
  }

  // Raw double quotes inside node labels frequently break Mermaid parsing
  if (/\[[^\]]*"[^\]]*\]/.test(trimmed)) {
    return { valid: false, error: 'Double quotes inside node labels are not allowed' };
  }

  // Colons inside square-bracket node labels also commonly break parsing
  if (/\[[^\]]*:[^\]]*\]/.test(trimmed)) {
    return { valid: false, error: 'Colons inside node labels are not allowed - rephrase without ":"' };
  }

  if (trimmed.split('\n').filter((l) => l.trim()).length < 2) {
    return { valid: false, error: 'Diagram must have at least one connection/edge line beyond the declaration' };
  }

  return { valid: true, error: null };
}

module.exports = { validateMermaidSyntax };
