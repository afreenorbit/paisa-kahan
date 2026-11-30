#!/usr/bin/env bash
# Build the image, push it to ECR, and point the Lightsail container service at it.
# Needs Docker running and the AWS CLI signed in to the account that owns the service.
#   bash scripts/deploy-lightsail.sh            # tag = short git sha
# The current deployment's environment (keys, PII_ENCRYPTION_KEY) is reused, so secrets
# never need to be typed here. Change env vars in the Lightsail console (Deployments → Modify).
set -euo pipefail
REGION=ap-south-1
SERVICE=paisa-kahan
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REPO="$ACCOUNT.dkr.ecr.$REGION.amazonaws.com/paisa-kahan"
TAG=${1:-$(git rev-parse --short HEAD)}

aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${REPO%%/*}"
docker build --platform linux/amd64 -t "$REPO:$TAG" .
docker push "$REPO:$TAG"

# Reuse the live deployment's containers + endpoint, swapping only the image.
CURRENT=$(aws lightsail get-container-services --region "$REGION" --service-name "$SERVICE" \
  --query 'containerServices[0].currentDeployment' --output json)
# Non-empty provider keys in .env are copied onto the live environment (never printed).
# PORT, DB_PATH, PUBLIC_BASE_URL and PII_ENCRYPTION_KEY stay as the live service has them.
CONTAINERS=$(node -e '
const fs=require("fs");const d=JSON.parse(process.argv[1]);const app=d.containers.app;app.image=process.argv[2];
const keep=new Set(["PORT","DB_PATH","PUBLIC_BASE_URL","PII_ENCRYPTION_KEY"]);
if(fs.existsSync(".env"))for(const line of fs.readFileSync(".env","utf8").split(/\r?\n/)){
  const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(!m||keep.has(m[1]))continue;const v=m[2].trim();if(v)(app.environment??={})[m[1]]=v;}
process.stdout.write(JSON.stringify(d.containers))' "$CURRENT" "$REPO:$TAG")
echo "Live env keys: $(node -e 'process.stdout.write(Object.keys(JSON.parse(process.argv[1]).app.environment||{}).sort().join(", "))' "$CONTAINERS")"
ENDPOINT=$(node -e 'const e=JSON.parse(process.argv[1]).publicEndpoint;process.stdout.write(JSON.stringify({containerName:e.containerName,containerPort:e.containerPort,healthCheck:e.healthCheck}))' "$CURRENT")
aws lightsail create-container-service-deployment --region "$REGION" --service-name "$SERVICE" \
  --containers "$CONTAINERS" --public-endpoint "$ENDPOINT" --query 'containerService.state' --output text
echo "Deploying $TAG → https://$(aws lightsail get-container-services --region "$REGION" --service-name "$SERVICE" --query 'containerServices[0].url' --output text | sed 's#https://##')"
