// Agents depend on this contract so a later OpenAI-compatible provider, such as Grok,
// can be added without changing agent implementations.
export type LlmGenerateRequest = {
  input: string;
  instructions?: string;
  maxOutputTokens?: number;
};

export type LlmGenerateResult = {
  outputText: string;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
};

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generate(request: LlmGenerateRequest): Promise<LlmGenerateResult>;
}
