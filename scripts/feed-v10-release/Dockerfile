FROM python:3.12-slim
WORKDIR /worker
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY *.py known-placeholder-hashes.json ./
COPY v10_release ./v10_release
CMD ["python","-m","v10_release.worker"]
