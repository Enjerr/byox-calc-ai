export type AngleMode = "rad" | "deg";

export type Complex = {
  re: number;
  im: number;
};

export type NumberNode = {
  type: "number";
  value: number;
  start?: number;
  end?: number;
};

export type SymbolNode = {
  type: "symbol";
  name: string;
  start?: number;
  end?: number;
};

export type UnaryNode = {
  type: "unary";
  op: "+" | "-" | "!";
  arg: ExprNode;
  start?: number;
  end?: number;
};

export type BinaryNode = {
  type: "binary";
  op: "+" | "-" | "*" | "/" | "^";
  left: ExprNode;
  right: ExprNode;
  start?: number;
  end?: number;
};

export type CallNode = {
  type: "call";
  callee: string;
  args: ExprNode[];
  start?: number;
  end?: number;
};

export type EquationNode = {
  type: "equation";
  left: ExprNode;
  right: ExprNode;
  start?: number;
  end?: number;
};

export type VectorNode = {
  type: "vector";
  elements: ExprNode[];
  start?: number;
  end?: number;
};

export type MatrixNode = {
  type: "matrix";
  rows: ExprNode[][];
  start?: number;
  end?: number;
};

export type ExprNode =
  | NumberNode
  | SymbolNode
  | UnaryNode
  | BinaryNode
  | CallNode
  | EquationNode
  | VectorNode
  | MatrixNode;

export type InputKind =
  | "explicit"
  | "equation"
  | "implicit"
  | "parametric"
  | "polar"
  | "surface3d"
  | "vertical"
  | "matrix"
  | "command";

export type SanitizeResult = {
  original: string;
  normalized: string;
  repairs: string[];
  kind: InputKind;
  lhsVar?: string;
  rhs?: string;
  paramExprs?: [string, string];
};

export type FixAction = {
  label: string;
  type: "set-expr" | "auto-fit" | "add-sliders" | "switch-rad" | "switch-3d" | "switch-complex";
  payload?: unknown;
};

export type DiagnosticItem = {
  severity: "error" | "warning" | "info" | "ok";
  code: string;
  title: string;
  message: string;
  suggestion?: string;
  fixAction?: FixAction;
};

export type Viewport = {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
};

export type StepCheckStatus = "start" | "valid" | "error" | "warning";

export type StepCheckItem = {
  index: number;
  raw: string;
  normalized: string;
  status: StepCheckStatus;
  diagnosis: string;
  ruleHint?: string;
  counterexample?: string;
  expected?: string;
};

export type StepCheckReport = {
  mode: "algebra" | "derivative" | "integral";
  allValid: boolean;
  firstErrorIndex: number;
  summary: string;
  steps: StepCheckItem[];
  plotCompare?: {
    exprA: string;
    exprB: string;
    labelA: string;
    labelB: string;
  };
};

export type EvalResult = {
  value: number;
  domainIssue?: string;
};

export type DifferentiateResult = {
  derivative: ExprNode;
  steps: string[];
};

export type IntegrateResult = {
  antiderivative: ExprNode | null;
  steps: string[];
};

export type SolveResult = {
  roots: number[];
  complexRoots?: Complex[];
  exactText: string[];
  steps: string[];
};

export type LimitResult = {
  exists: boolean;
  value: number | null;
  leftLimit: number | null;
  rightLimit: number | null;
  classification: "finite" | "removable" | "asymptote" | "jump" | "oscillating" | "infinite";
  explanation: string;
};

export type ParseErrorDetails = {
  message: string;
  column: number;
  token: string;
  suggestion?: string;
};
