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
CONTAINERS=$(node -e 'const d=JSON.parse(process.argv[1]);d.containers.app.image=process.argv[2];process.stdout.write(JSON.stringify(d.containers))' "$CURRENT" "$REPO:$TAG")
ENDPOINT=$(node -e 'const e=JSON.parse(process.argv[1]).publicEndpoint;process.stdout.write(JSON.stringify({containerName:e.containerName,containerPort:e.containerPort,healthCheck:e.healthCheck}))' "$CURRENT")
aws lightsail create-container-service-deployment --region "$REGION" --service-name "$SERVICE" \
  --containers "$CONTAINERS" --public-endpoint "$ENDPOINT" --query 'containerService.state' --output text
echo "Deploying $TAG → https://$(aws lightsail get-container-services --region "$REGION" --service-name "$SERVICE" --query 'containerServices[0].url' --output text | sed 's#https://##')"
