declare module '*?raw' {
  const text: string
  export default text
}

declare module 'virtual:react-runtime' {
  export const reactBundle: string
}

declare module 'sucrase/dist/esm/parser/index.js' {
  export interface SucraseToken {
    type: number
    start: number
    end: number
  }
  export function parse(
    input: string,
    isJSXEnabled: boolean,
    isTypeScriptEnabled: boolean,
    isFlowEnabled: boolean
  ): { tokens: SucraseToken[] }
}

declare module 'sucrase/dist/esm/parser/tokenizer/types.js' {
  export const TokenType: {
    jsxTagStart: number
    jsxTagEnd: number
    jsxName: number
    jsxText: number
    slash: number
    dot: number
    eq: number
    string: number
    braceL: number
    braceR: number
    parenL: number
    parenR: number
    bracketL: number
    bracketR: number
    comma: number
    ellipsis: number
    name: number
    _function: number
    _const: number
    _let: number
  }
}
