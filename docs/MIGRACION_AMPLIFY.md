# Migración de Render a AWS Amplify

Este repositorio despliega la API Express como una función AWS Lambda y publica sus rutas mediante Amazon API Gateway. Amplify administra el despliegue del backend; Amplify Hosting no ejecuta directamente un servidor Express persistente. PostgreSQL debe seguir en Render o migrarse por separado a PostgreSQL administrado, por ejemplo Amazon RDS for PostgreSQL.

## Preparar el proyecto

1. Crea una aplicación Amplify Gen 2 conectada a este repositorio y habilita el despliegue del backend para la rama que usarás.
2. Amplify necesita los permisos para desplegar funciones Lambda, API Gateway y CloudFormation. Conserva los permisos de despliegue recomendados por Amplify.
3. En los secretos de la rama de Amplify agrega `DATABASE_URL` y `JWT_SECRET`. No los guardes en el repositorio ni como variables de texto sin protección.
4. Configura las variables no secretas de la función en Amplify antes de desplegar:
   - `CORS_ORIGINS`: orígenes exactos del frontend, separados por comas.
   - `FIREBASE_PROJECT_ID` (opcional, predeterminado `fliigo`).
   - `FLIGO_PLATFORM_TENANT_ID`, `JWT_EXPIRES_IN`, `LATEST_VERSION_CODE`, `LATEST_VERSION_NAME`, `LATEST_APK_URL`, `LATEST_NOVEDADES`, `FORZAR_ACTUALIZACION` y `PAGO_MOVIL_BANCO`, `PAGO_MOVIL_TELEFONO`, `PAGO_MOVIL_DOCUMENTO`, `PAGO_MOVIL_TITULAR`, si los personalizas.
5. Si la base de datos queda en RDS privado, configura la función y la base de datos en la misma VPC. Permite desde el grupo de seguridad de Lambda el puerto TCP de PostgreSQL (5432) al grupo de seguridad de RDS. Usa una URL TLS y conserva la validación del certificado; `PGSSL_REJECT_UNAUTHORIZED` queda en `true` por defecto.
6. La compilación de Amplify ejecuta `amplify.yml`. En despliegues manuales con CLI usa `npx ampx pipeline-deploy --branch <rama> --app-id <id-de-aplicacion>`.

## Copiar PostgreSQL desde Render

Haz primero una copia de seguridad y usa una base destino vacía. Sustituye las URLs localmente; no las pegues en este repositorio ni en logs compartidos. Con las herramientas `pg_dump` y `pg_restore` instaladas, en PowerShell:

```powershell
$env:PGSSLMODE = 'require'
pg_dump --format=custom --no-owner --no-acl --dbname "$env:RENDER_DATABASE_URL" --file fligo.dump
pg_restore --clean --if-exists --no-owner --no-acl --dbname "$env:AMPLIFY_DATABASE_URL" .\fligo.dump
```

`AMPLIFY_DATABASE_URL` debe apuntar a PostgreSQL destino (por ejemplo, RDS), no a Amplify Hosting. `--clean` elimina objetos existentes en la base destino, por eso debe ser una base vacía o específicamente preparada para esta restauración. Verifica los conteos de tablas y los datos de negocio antes de cambiar el backend.

Si la base destino todavía no tiene las migraciones aplicadas, restaura el dump completo: este ya contiene el esquema y los datos de Render. No ejecutes las migraciones SQL de nuevo sin comprobar su estado.

## Activar y validar

Al finalizar el despliegue, Amplify generará `amplify_outputs.json`; la URL aparece en `custom.FligoApi.endpoint`. Configura esa URL como base de la API en el frontend y actualiza `CORS_ORIGINS` con el origen real del frontend.

Comprueba `<endpoint>/api/health`, el inicio de sesión Firebase, una consulta autenticada y operaciones de lectura/escritura antes de cambiar el frontend de producción. Conserva Render disponible hasta validar datos, autenticación, permisos y comportamiento de las rutas. La limitación de solicitudes de autenticación usa almacenamiento en memoria del proceso; con Lambda no es compartida entre instancias, así que para límites globales debe usarse un almacén compartido.
