"""Real pretrained inference. First run downloads model weights. Requires ffmpeg."""
import os, subprocess, tempfile
from pathlib import Path
from functools import lru_cache

@lru_cache
def models():
    from transformers import pipeline
    return (
        pipeline('sentiment-analysis',model=os.getenv('TEXT_MODEL','distilbert/distilbert-base-uncased-finetuned-sst-2-english'),device=-1),
        pipeline('automatic-speech-recognition',model=os.getenv('ASR_MODEL','openai/whisper-tiny'),device=-1),
        pipeline('zero-shot-image-classification',model=os.getenv('VISUAL_MODEL','openai/clip-vit-base-patch32'),device=-1),
    )

def command(args):
    return subprocess.run(args,check=True,capture_output=True,timeout=60)

def analyze(path,transcript=''):
    import json
    from PIL import Image
    probe=json.loads(command(['ffprobe','-v','quiet','-show_format','-show_streams','-of','json',str(path)]).stdout)
    duration=float(probe['format'].get('duration',0))
    if not 0<duration<=180: raise ValueError('Video must be between 0 and 180 seconds')
    sentiment,asr,visual=models()
    def text_signal(text,detail):
        if not text.strip(): return None
        out=sentiment(text,truncation=True,max_length=512)[0]
        return dict(label=out['label'].lower(),score=float(out['score']),detail=detail+' English SST-2 classifier; first 512 tokens only. Not calibrated confidence.')
    with tempfile.TemporaryDirectory() as tmp:
        audio_text=''
        if any(s['codec_type']=='audio' for s in probe['streams']):
            wav=str(Path(tmp)/'audio.wav')
            command(['ffmpeg','-nostdin','-v','error','-i',str(path),'-vn','-ac','1','-ar','16000',wav])
            audio_text=asr(wav,chunk_length_s=30)['text']
        frames=str(Path(tmp)/'frame-%02d.jpg')
        command(['ffmpeg','-nostdin','-v','error','-i',str(path),'-vf','fps=1/30,scale=512:-2','-frames:v','6',frames])
        labels=['a cheerful scene','a tense scene','a calm scene']
        totals={label:0.0 for label in labels};count=0
        for frame in Path(tmp).glob('frame-*.jpg'):
            with Image.open(frame) as image:
                for item in visual(image,candidate_labels=labels): totals[item['label']]+=float(item['score'])
            count+=1
        winner=max(totals,key=totals.get)
        return dict(source='transformers',durationSeconds=duration,transcript=transcript or audio_text,
            text=text_signal(transcript or audio_text,'Text sentiment.'),
            audio=text_signal(audio_text,'Sentiment of ASR transcript, not vocal emotion.'),
            visual=dict(label=winner,score=totals[winner]/count,detail=f'CLIP relative scene association averaged over {count} frames; not emotion recognition.') if count else None)
