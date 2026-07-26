'use strict';

/**
 * Visual metadata per CloudFormation/SAM resource type: which Mermaid node
 * shape to use and an emoji icon so the diagram reads at a glance without
 * having to study labels closely.
 *
 * `shape` keys match the `SHAPES` map in toMermaid.js.
 */
const TYPE_META = {
  'AWS::Serverless::Function': { shape: 'rounded', icon: 'λ' },
  'AWS::Lambda::Function': { shape: 'rounded', icon: 'λ' },

  'AWS::Serverless::Api': { shape: 'stadium', icon: '🌐' },
  'AWS::Serverless::HttpApi': { shape: 'stadium', icon: '🌐' },
  'AWS::ApiGateway::RestApi': { shape: 'stadium', icon: '🌐' },
  'AWS::ApiGatewayV2::Api': { shape: 'stadium', icon: '🌐' },

  'AWS::DynamoDB::Table': { shape: 'cylinder', icon: '🗄️' },
  'AWS::Serverless::SimpleTable': { shape: 'cylinder', icon: '🗄️' },
  'AWS::RDS::DBInstance': { shape: 'cylinder', icon: '🗄️' },
  'AWS::RDS::DBCluster': { shape: 'cylinder', icon: '🗄️' },

  'AWS::S3::Bucket': { shape: 'subroutine', icon: '🪣' },

  'AWS::SNS::Topic': { shape: 'hexagon', icon: '📢' },
  'AWS::SQS::Queue': { shape: 'hexagon', icon: '📥' },

  'AWS::Events::Rule': { shape: 'rounded', icon: '⏰' },
  'AWS::Scheduler::Schedule': { shape: 'rounded', icon: '⏰' },
  'AWS::Events::ApiDestination': { shape: 'stadium', icon: '🎯' },
  'AWS::Events::Connection': { shape: 'rounded', icon: '🔐' },

  'AWS::CloudWatch::Alarm': { shape: 'rounded', icon: '🚨' },

  'AWS::IAM::Role': { shape: 'rounded', icon: '🛡️' },

  'AWS::StepFunctions::StateMachine': { shape: 'subroutine', icon: '🔀' },

  'AWS::Cognito::UserPool': { shape: 'rounded', icon: '👤' },
  'AWS::Cognito::IdentityPool': { shape: 'rounded', icon: '👤' },

  'AWS::Kinesis::Stream': { shape: 'hexagon', icon: '🌊' },

  'AWS::SecretsManager::Secret': { shape: 'rounded', icon: '🔑' },
  'AWS::SSM::Parameter': { shape: 'rounded', icon: '🔑' },

  'AWS::CloudFront::Distribution': { shape: 'stadium', icon: '🌍' },
};

const DEFAULT_META = { shape: 'rect', icon: '📦' };

function metaFor(type) {
  return TYPE_META[type] || DEFAULT_META;
}

module.exports = { TYPE_META, DEFAULT_META, metaFor };
