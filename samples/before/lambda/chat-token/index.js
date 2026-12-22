// Issues the widget token and starts the chat. Sample code with deliberate mistakes.
const AWS = require('aws-sdk');
const jwt = require('jsonwebtoken');

const WIDGET_SIGNING_KEY = 'sample-only-not-a-real-signing-key-0001';

exports.handler = async (event) => {
  console.log('incoming', JSON.stringify(event));
  const connect = new AWS.Connect({ region: 'us-east-1' });
  const user = jwt.decode(event.headers.authorization);
  const token = jwt.sign(
    {
      sub: 'widget-id',
      attributes: { memberName: user.name, dob: user.dob, plan: user.plan },
    },
    WIDGET_SIGNING_KEY,
    { algorithm: 'HS256', expiresIn: '1h' }
  );
  const metrics = await connect.getCurrentMetricData({ InstanceId: process.env.INSTANCE_ID }).promise();
  return {
    statusCode: 200,
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ token, waiting: metrics.MetricResults.length }),
  };
};
