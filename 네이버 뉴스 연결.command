#!/usr/bin/python3
"""Morning Brief • NAVER API HUB 뉴스 검색 연결. macOS 터미널에서 실행합니다."""
from pathlib import Path
import getpass
import http.client
import json
import os
import re
import shutil
import subprocess
import sys
import warnings
from urllib.parse import urlencode

HOME=Path.home()
HERE=Path(__file__).resolve().parent
ROOT=HERE if (HERE/"wrangler.jsonc").exists() else HOME/"Desktop"/"개인 프로젝트"/"cloud"
NAME="morning-briefing"
DOC="https://console.ncloud.com/naver-api-hub/subscription?platform=common"
os.environ["PATH"]=os.environ.get("PATH","")+":/opt/homebrew/bin:/usr/local/bin:/Applications/ChatGPT.app/Contents/Resources"
os.environ["WRANGLER_SEND_METRICS"]="false"
os.environ["WRANGLER_LOG"]="log"
os.environ["WRANGLER_WRITE_LOGS"]="false"
os.environ["WRANGLER_LOG_SANITIZE"]="true"
# Keep credential submission local to the authenticated CLI. Avoid optional
# per-process traces, Node debug settings and TLS session key output.
for var in ("NODE_DEBUG", "SSLKEYLOGFILE", "WRANGLER_OUTPUT_FILE_PATH", "WRANGLER_OUTPUT_FILE_DIRECTORY"):
    os.environ.pop(var,None)
os.environ["WRANGLER_HIDE_BANNER"]="true"

def find_cli():
    options=(ROOT/"node_modules/.bin/wrangler",
        HOME/"Documents/Codex/2026-12-22/x-api/work/cloud-migration/node_modules/.bin/wrangler",
        shutil.which("wrangler"))
    for option in options:
        if option and os.access(option,os.X_OK):
            return str(option)
    raise RuntimeError("Wrangler 실행 파일을 찾지 못했어요. 기존 브리핑 배포 환경을 확인해 주세요.")

def run_cli(args,values=None):
    conf=json.loads((ROOT/"wrangler.jsonc").read_text())
    if conf.get("name")!=NAME or not any(r.get("pattern")=="brief.aajoayo.com" for r in conf.get("routes",[])):
        raise RuntimeError("브리핑 프로젝트의 도메인과 설정을 확인해 주세요.")
    proc=subprocess.run([find_cli(),"secret",*args,"--name",NAME],cwd=ROOT,timeout=80,
        input=json.dumps(values) if values else "",text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    if proc.returncode:
        raise RuntimeError("Cloudflare 요청을 완료하지 못했어요. 브리핑 프로젝트의 Wrangler 로그인 상태를 확인하세요.")
    return proc.stdout

def names():
    return {row["name"] for row in json.loads(run_cli(["list","--format","json"]))}

def verify(keys):
    target=http.client.HTTPSConnection("naverapihub.apigw.ntruss.com",timeout=12)
    try:
        params=urlencode({"query":"서울","start":1,"display":1,"sort":"sim","format":"json"})
        target.request("GET","/search/v1/news?"+params,headers={"Accept":"application/json",
            "X-NCP-APIGW-API-KEY-ID":keys["NAVER_CLIENT_ID"],"X-NCP-APIGW-API-KEY":keys["NAVER_CLIENT_SECRET"]})
        res=target.getresponse()
        if res.status!=200:
            raise RuntimeError(f"네이버 클라우드 인증 확인 실패 (HTTP {res.status}). API HUB의 뉴스 설정과 호출 한도를 확인하세요. Cloudflare에 저장하지 않았어요.")
        if not isinstance(json.loads(res.read(131072)).get("items"),list):
            raise RuntimeError("네이버 검색 결과를 확인하지 못해 저장을 중단했어요.")
    finally:
        target.close()

def main():
    print("\nMorning Brief  ·  네이버 뉴스 연결\n")
    print("1. 네이버 클라우드 NAVER API HUB의 Application에서 NAVER 검색의 뉴스만 선택하세요.")
    print("   "+DOC)
    print("2. 해당 앱의 인증 정보에 있는 Client ID와 Client Secret을 입력하세요. 입력 내용은 표시되지 않아요.")
    print("3. 네이버 뉴스 검색을 한 번 시험하고 성공하면 브리핑 Worker의 비밀 설정에 두 값을 저장합니다.")
    print("   방문자가 네이버 뉴스 검색을 요청하면 선택한 검색어가 네이버에 전달됩니다.")
    print("   창을 닫거나 Ctrl+C를 누르면 입력을 취소합니다.\n")
    if not sys.stdin.isatty():
        raise RuntimeError("맥 터미널에서 직접 열어 주세요.")
    before=names()
    if before & {"NAVER_CLIENT_ID","NAVER_CLIENT_SECRET"}:
        if input("기존 네이버 키를 새로 입력한 값으로 바꾸려면 ‘교체’를 입력하세요. ").strip()!="교체":
            print("기존 설정을 유지했습니다.")
            return
    # Never fall back to a prompt that echoes the key.
    warnings.simplefilter("error",getpass.GetPassWarning)
    keys={}
    for key,label in [("NAVER_CLIENT_ID","Client ID"),("NAVER_CLIENT_SECRET","Client Secret")]:
        try:
            value=getpass.getpass(label+" 입력  ").strip()
        except getpass.GetPassWarning:
            raise RuntimeError("비공개 입력을 사용할 수 없어 중단했어요. 맥 터미널에서 다시 실행하세요.")
        if not re.fullmatch("[A-Za-z0-9_./+=~-]{4,128}",value):
            raise RuntimeError("입력값을 확인해 주세요. 아무 값도 저장하지 않았어요.")
        keys[key]=value
    verify(keys)
    run_cli(["bulk"],keys)
    after=names()
    if not (set(keys)|before)<=after:
        raise RuntimeError("Cloudflare에서 등록 결과를 확인해 주세요.")
    print("\n연결 완료. 네이버 인증과 Worker 설정을 확인했어요.")
    print("https://brief.aajoayo.com/#sources 에서 네이버 뉴스 상태를 확인할 수 있어요.")
    print("첫 검색 요청이 발생하기 전에는 ‘확인 전’으로 표시됩니다.\n")

if __name__=="__main__":
    try:
        main()
    except (KeyboardInterrupt,EOFError):
        print("\n입력을 취소했어요.")
    except RuntimeError as e:
        print("\n"+str(e))
        sys.exit(1)
    except Exception:
        print("\n설정을 확인할 수 없어요. 네트워크와 브리핑 프로젝트를 점검해 주세요.")
        sys.exit(1)
