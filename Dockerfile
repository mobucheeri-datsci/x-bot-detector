# Build stage: train the model from the pinned dataset. The build fails unless the
# model reproduces the golden predictions in src/golden.json.
FROM python:3.13-slim AS train
WORKDIR /build
COPY requirements-train.txt .
RUN pip install --no-cache-dir -r requirements-train.txt
COPY src/features.py src/train_visible.py src/golden.json src/
RUN python -m src.train_visible --out /build/model --check

# Runtime stage: only the API, the feature module and the trained model.
FROM python:3.13-slim
RUN useradd --create-home --uid 1000 app
WORKDIR /code
COPY requirements-api.txt .
RUN pip install --no-cache-dir -r requirements-api.txt
COPY api/app.py api/app.py
COPY src/features.py src/features.py
COPY --from=train /build/model models/release
ENV MODEL_DIR=/code/models/release PYTHONUNBUFFERED=1
USER app
EXPOSE 7860
CMD ["uvicorn", "api.app:app", "--host", "0.0.0.0", "--port", "7860", "--no-access-log"]
