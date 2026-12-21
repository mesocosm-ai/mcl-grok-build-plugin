/**
 * Convert the DeepSeek Harness tool parameter descriptions into the JSON
 * Schema that MCP `tools/list` requires.
 *
 * The Host modules describe parameters as
 *
 *   { space: { type: 'string', required: true, description: '…', enum: […] } }
 *
 * with the DSH-only `json` type meaning "any JSON value". MCP hosts ignore
 * unknown keywords and dislike non-standard `required` flags inside a property,
 * so `required` is hoisted to the schema level and `json` becomes `{}`.
 */

const TYPE_MAP = Object.freeze({
  string: { type: 'string' },
  number: { type: 'number' },
  integer: { type: 'integer' },
  boolean: { type: 'boolean' },
  array: { type: 'array', items: {} },
  object: { type: 'object', additionalProperties: true },
  json: {},
})

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** JSON Schema for one described property. */
export function propertySchema(description) {
  const source = isRecord(description) ? description : {}
  const base = TYPE_MAP[String(source.type || 'string')] || {}
  const schema = { ...base }
  if (typeof source.description === 'string' && source.description.length > 0) {
    schema.description = source.description
  }
  if (Array.isArray(source.enum) && source.enum.length > 0) {
    schema.enum = source.enum.slice()
    if (schema.type === undefined) schema.type = 'string'
  }
  if (source.default !== undefined) schema.default = source.default
  return schema
}

/**
 * @param {{ parameters?: Record<string, unknown> }} tool
 */
export function inputSchemaForTool(tool) {
  const parameters = isRecord(tool?.parameters) ? tool.parameters : {}
  const properties = {}
  const required = []
  for (const [name, description] of Object.entries(parameters)) {
    properties[name] = propertySchema(description)
    if (isRecord(description) && description.required === true) required.push(name)
  }
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  }
}

/** The six tools keyed by name, with JSON Schema attached. */
export function toolDefinitions(tools) {
  return (Array.isArray(tools) ? tools : []).map(tool => ({
    tool,
    name: String(tool?.name || ''),
    description: String(tool?.description || ''),
    inputSchema: inputSchemaForTool(tool),
  }))
}
