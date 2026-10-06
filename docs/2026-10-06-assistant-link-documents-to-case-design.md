# Vincular documentos del assistant a casos — Diseño

**Fecha:** 2026-10-06  
**Estado:** Diseño aprobado por el usuario; pendiente de revisión de la especificación

## Objetivo

Cuando el usuario pida al assistant vincular un documento a un caso, el archivo debe quedar listado en `Documentos del caso` (`src/components/cases/case-documents.tsx`) y estar disponible mediante las funciones existentes de descarga y análisis.

Se admiten dos orígenes: archivos adjuntos a la conversación del assistant y documentos generados por el assistant.

## Contexto actual

- `CaseDocuments` consulta `public.documents` filtrando por `case_id`; se suscribe a Realtime para refrescar la lista. Descarga desde el bucket privado `case-documents` y el análisis parte de esos registros.
- Los adjuntos conversacionales se persisten como `document_analyses` y sus binarios están en `document-analysis-inputs`. Los adjuntos no se convierten automáticamente en filas de `documents`.
- Los archivos generados se representan en `creations`; algunos tienen `storage_path` y otros pueden tener el resultado en `output_json`.
- El assistant enruta escrituras a través de planes y `workflow-bridge`; el contexto de caso debe validarse en servidor. No se debe permitir que el modelo escriba directamente en tablas o Storage.

## Diseño

### Acción de vinculación

Añadir una acción estructurada `link_document_to_case` al catálogo del assistant, disponible en conversaciones de caso y en PE08 cuando el caso destino se haya resuelto explícitamente con las herramientas de contexto. La acción recibe el identificador de origen y su tipo (`document_analysis` o `creation`), además de la referencia al caso resuelta; el servidor valida ese destino contra organización, conversación y acceso del usuario, sin confiar en IDs arbitrarios del modelo.

La acción pasa por el orquestador y el límite de autoridad existente. El servidor valida que:

- La conversación pertenece al usuario y que el usuario puede acceder al caso de destino.
- El origen pertenece a la organización del usuario y es accesible desde esa conversación o caso.
- El origen está en un estado utilizable y tiene contenido descargable.
- La repetición de la acción no crea filas ni copias duplicadas.

### Persistencia canónica para la pestaña

La ejecución de la acción materializa el archivo en el bucket privado `case-documents` y crea una fila en `documents` con `case_id`, nombre, MIME, tamaño, checksum y ruta de Storage. Para adjuntos, el origen es `document_analyses`; para creaciones, el origen es `creations`. El flujo preserva los metadatos del origen y usa claves idempotentes para reintentos.

No se cambia la consulta ni el diseño visual de `CaseDocuments`: Realtime debe hacer aparecer la nueva fila en la lista existente, y las operaciones de descarga/análisis siguen usando el contrato actual de `documents`.

### Seguridad y errores

- Las validaciones y escrituras se ejecutan del lado servidor, con organización y usuario derivados del contexto autenticado/validado.
- No se aceptan IDs de otro tenant, de otra conversación/caso, ni fuentes no permitidas.
- Si la carga/copia del binario o la inserción falla, se limpia el objeto recién copiado cuando sea seguro hacerlo y no se informa éxito. Los reintentos con el mismo origen son idempotentes.
- Si una creación no contiene un archivo o contenido que pueda persistirse, la acción falla con un error de dominio claro en lugar de generar un documento vacío.

## Flujo

```text
Petición del usuario
  → assistant busca/identifica el adjunto o la creación
  → submit_plan(link_document_to_case)
  → validación del origen y del caso en servidor
  → copia/materialización en case-documents + fila documents
  → Realtime refresca CaseDocuments
```

## Fuera de alcance

- Cambiar el flujo de análisis de documentos o el diseño de la pestaña.
- Adjuntar automáticamente todo archivo que pase por una conversación.
- Permitir vincular documentos entre organizaciones o casos sin petición explícita.
- Cambiar la creación o descarga de documentos cuando el usuario no pide vincularlos a un caso.

## Criterios de aceptación

1. Al pedir vincular un adjunto del chat a un caso, el documento aparece en `Documentos del caso` con su nombre correcto y puede descargarse.
2. Al pedir vincular un documento generado que tiene contenido persistible, aparece de igual forma y puede descargarse.
3. Un análisis posterior desde la pestaña puede seleccionar el documento y usar el flujo existente.
4. Un origen inexistente, no autorizado, de otro caso/conversación o sin contenido descargable no crea filas visibles ni objetos huérfanos.
5. Repetir la misma solicitud no crea documentos duplicados.
6. La acción no permite al modelo escoger un `case_id` fuera del alcance validado de la conversación.

## Verificación prevista

- Pruebas unitarias del contrato de acción, validación de recursos, autorización e idempotencia.
- Pruebas de la materialización/copia para ambos tipos de origen y de limpieza ante fallos.
- `SUPABASE_URL=http://localhost SUPABASE_ANON_KEY=test deno test --no-check -A supabase/functions`.
- `npm run typecheck && npm run lint` para el impacto de frontend, si se requiere.
