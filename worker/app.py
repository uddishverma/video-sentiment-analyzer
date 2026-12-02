import os,secrets,tempfile
from pathlib import Path
from fastapi import FastAPI,File,Form,UploadFile,Header,HTTPException
from starlette.concurrency import run_in_threadpool
from pipeline import analyze
app=FastAPI()
@app.get('/health')
def health(): return {'ok':True}
@app.post('/analyze')
async def endpoint(video:UploadFile=File(...),transcript:str=Form(''),authorization:str=Header('')):
    token=os.getenv('INFERENCE_TOKEN','')
    if not token or not secrets.compare_digest(authorization,'Bearer '+token): raise HTTPException(401,'Unauthorized')
    if len(transcript)>20000: raise HTTPException(400,'Transcript too long')
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'input';size=0
        with path.open('wb') as out:
            while chunk:=await video.read(1024*1024):
                size+=len(chunk)
                if size>20*1024*1024: raise HTTPException(413,'Video too large')
                out.write(chunk)
        try: return await run_in_threadpool(analyze,path,transcript)
        except Exception as e:
            import logging
            logging.exception('Inference failed')
            raise HTTPException(422,'Unable to analyze video') from e
