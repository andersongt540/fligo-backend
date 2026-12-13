import { defineBackend } from '@aws-amplify/backend';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import { fligoApi } from './functions/fligoApi/resource';

const backend = defineBackend({ fligoApi });
const apiStack = backend.createStack('FligoApiStack');
const api = new apigateway.RestApi(apiStack, 'FligoRestApi', {
  restApiName: 'Fligo API',
  endpointTypes: [apigateway.EndpointType.REGIONAL],
  deployOptions: { stageName: 'prod' }
});

api.root.addProxy({
  defaultIntegration: new apigateway.LambdaIntegration(backend.fligoApi.resources.lambda),
  anyMethod: true
});

backend.addOutput({
  custom: {
    FligoApi: {
      endpoint: api.url
    }
  }
});
