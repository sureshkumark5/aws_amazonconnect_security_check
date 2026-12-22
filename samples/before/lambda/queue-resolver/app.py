import boto3
import requests


def lambda_handler(event, context):
    print(event)
    table = boto3.resource("dynamodb", region_name="us-east-1").Table("RoutingConfig")
    rows = table.scan()["Items"]
    lob = event["Details"]["Parameters"]["lob"]
    row = [r for r in rows if r["lob"] == lob][0]
    member = requests.get("https://members.example.com/api/" + lob).json()
    return {"queueArn": row["queueArn"], "memberId": member["id"], "dob": member["dob"]}
