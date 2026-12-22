"""Returns the queue for a line of business. Falls back to the flow's default route. Sample code."""
import os

import boto3
from aws_lambda_powertools import Logger
from botocore.config import Config

logger = Logger(service="queue-resolver")
table = boto3.resource(
    "dynamodb",
    config=Config(connect_timeout=1, read_timeout=1, retries={"max_attempts": 2, "mode": "standard"}),
).Table(os.environ["ROUTING_TABLE"])


def lambda_handler(event, context):
    contact_id = event["Details"]["ContactData"]["ContactId"]
    lob = event["Details"]["Parameters"].get("lob", "unknown")
    try:
        row = table.get_item(Key={"lob": lob})["Item"]
        logger.info("route found", extra={"contact_id": contact_id, "lob": lob})
        return {"queueArn": row["queueArn"], "lobCode": lob, "routeReason": "CONFIG"}
    except Exception:
        # No queueArn: the flow's own error branch then uses its fixed default queue.
        logger.exception("route lookup failed", extra={"contact_id": contact_id, "lob": lob})
        return {"queueArn": "", "lobCode": lob, "routeReason": "RESOLVER_ERROR"}
