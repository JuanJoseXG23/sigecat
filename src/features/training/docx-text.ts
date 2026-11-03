/**
 * Texto de un Word (.docx), leído en el mismo navegador: el archivo no se envía a ningún lado.
 * La librería se descarga solo cuando alguien sube un Word.
 */
export async function extractDocxText(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith('.docx'))
    throw new Error('Elige un archivo de Word en formato .docx (los .doc antiguos no se leen).')
  const mammoth = await import('mammoth')
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
  const text = result.value.replace(/\n{3,}/g, '\n\n').trim()
  if (!text) throw new Error('El Word no tiene texto que se pueda leer.')
  return text
}
