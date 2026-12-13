import { defineFunction, secret } from '@aws-amplify/backend';

export const fligoApi = defineFunction({
  name: 'fligo-api',
  entry: './handler.js',
  runtime: 22,
  timeoutSeconds: 28,
  memoryMB: 1024,
  environment: {
    NODE_ENV: 'production',
    DATABASE_URL: secret('DATABASE_URL'),
    JWT_SECRET: secret('JWT_SECRET'),
    CORS_ORIGINS: process.env.CORS_ORIGINS || 'https://fliigo.web.app,https://fliigo.app',
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID || 'fliigo',
    FLIGO_PLATFORM_TENANT_ID: process.env.FLIGO_PLATFORM_TENANT_ID || '',
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '8h',
    PGSSL_REJECT_UNAUTHORIZED: process.env.PGSSL_REJECT_UNAUTHORIZED || 'true',
    PG_POOL_MAX: '1',
    LATEST_VERSION_CODE: process.env.LATEST_VERSION_CODE || '2',
    LATEST_VERSION_NAME: process.env.LATEST_VERSION_NAME || '1.1.0',
    LATEST_APK_URL: process.env.LATEST_APK_URL || 'https://github.com/andersongt540/fliigo-apk/releases/download/v0.0.6/app-release.apk',
    LATEST_NOVEDADES: process.env.LATEST_NOVEDADES || 'Actualización disponible con mejoras en deudas, pagos y liquidación.',
    FORZAR_ACTUALIZACION: process.env.FORZAR_ACTUALIZACION || 'false',
    PAGO_MOVIL_BANCO: process.env.PAGO_MOVIL_BANCO || '',
    PAGO_MOVIL_TELEFONO: process.env.PAGO_MOVIL_TELEFONO || '',
    PAGO_MOVIL_DOCUMENTO: process.env.PAGO_MOVIL_DOCUMENTO || '',
    PAGO_MOVIL_TITULAR: process.env.PAGO_MOVIL_TITULAR || ''
  }
});
