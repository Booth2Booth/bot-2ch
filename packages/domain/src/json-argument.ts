import { Result } from 'neverthrow';

export const parseJSON = Result.fromThrowable((text: string): unknown => JSON.parse(text));

/** Some MCP clients send an object argument as a string of JSON. */
export const readJSONArgument = (input: unknown): unknown => (typeof input === 'string' ? parseJSON(input).unwrapOr(null) : input);
