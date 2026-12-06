// The columns the screens read for a discovery resource: everything except its text and its full analysis, with a few counts from the analysis.
export const RES_META = `id, kind, name, url, mime, size, note, extracted, LENGTH(COALESCE(text, '')) AS chars, created_at, analyzed_at,
  json_array_length(json_extract(analysis, '$.topics')) AS a_topics, json_array_length(json_extract(analysis, '$.terms')) AS a_terms,
  json_array_length(json_extract(analysis, '$.procedures')) AS a_procedures, json_extract(analysis, '$.minutesToRead') AS a_minutes, json_extract(analysis, '$.summary') AS a_summary`;
