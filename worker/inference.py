"""SageMaker PyTorch inference toolkit entrypoint (source_dir=worker)."""
import json,os,tempfile
from pathlib import Path
import boto3
from pipeline import analyze,models
def model_fn(model_dir): return models()
def input_fn(body,content_type):
    if content_type!='application/json': raise ValueError('JSON required')
    data=json.loads(body)
    if data['bucket']!=os.environ['S3_BUCKET'] or not data['key'].startswith('videos/'): raise ValueError('Invalid object location')
    return data
def predict_fn(data,model):
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'input';s3=boto3.client('s3')
        if s3.head_object(Bucket=data['bucket'],Key=data['key'])['ContentLength']>20*1024*1024: raise ValueError('Object too large')
        s3.download_file(data['bucket'],data['key'],str(path));result=analyze(path,data.get('transcript',''));result['source']='sagemaker';return result
def output_fn(result,accept): return json.dumps(result),'application/json'
