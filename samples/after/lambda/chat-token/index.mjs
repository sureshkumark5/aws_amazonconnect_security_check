// Issues a short-lived widget token to a signed-in member. Sample code.
import { Logger } from '@aws-lambda-powertools/logger';
import { getSecret } from '@aws-lambda-powertools/parameters/secrets';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import jwt from 'jsonwebtoken';

const logger = new Logger({ serviceName: 'chat-token' });
const verifier = CognitoJwtVerifier.create({
  userPoolId: process.env.USER_POOL_ID,
  clientId: process.env.CLIENT_ID,
  tokenUse: 'access',
});
const headers = { 'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN };

export const handler = async (event) => {
  try {
    const session = await verifier.verify(event.headers.authorization.replace('Bearer ', ''));
    const key = await getSecret(process.env.WIDGET_SECRET_ARN, { maxAge: 300 });
    const token = jwt.sign(
      { sub: process.env.WIDGET_ID, attributes: { sessionRef: session.jti } },
      key,
      { algorithm: 'HS256', expiresIn: '5m' }
    );
    return { statusCode: 200, headers, body: JSON.stringify({ token }) };
  } catch (err) {
    logger.error('token refused', { requestId: event.requestContext?.requestId, reason: err.name });
    return { statusCode: 401, headers, body: JSON.stringify({ message: 'Please sign in again.' }) };
  }
};
