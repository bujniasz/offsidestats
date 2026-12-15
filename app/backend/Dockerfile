FROM python:3.11-slim

WORKDIR /offsidestats

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . ./app/backend

CMD ["uvicorn", "app.backend.main:application", "--host", "0.0.0.0", "--port", "8000"]
