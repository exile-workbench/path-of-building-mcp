// The log a host hands to Path of Building's commands: fields first, then the line's name when it has one, as pino takes them.
type Write = (fields: object, line?: string) => void;

export type HostLogger = {
  readonly info: Write;
  readonly warn: Write;
  readonly error: Write;
};
