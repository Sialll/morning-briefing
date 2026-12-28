"""Offline checks only. Both network traffic and the Wrangler process are mocked."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest import mock
from urllib.parse import parse_qs,urlsplit


class SetupTest(unittest.TestCase):
    def setUp(self):
        script=Path(__file__).resolve().parents[1]/"네이버 뉴스 연결.command"
        self.redact=mock.patch.dict(os.environ,{"WRANGLER_WRITE_LOGS":"true","WRANGLER_LOG_SANITIZE":"false",
            "NODE_DEBUG":"http","SSLKEYLOGFILE":"unused","WRANGLER_OUTPUT_FILE_DIRECTORY":"unused"})
        self.redact.start()
        self.addCleanup(self.redact.stop)
        self.main=runpy.run_path(str(script))["main"]
        self.patch=stack=contextlib.ExitStack()
        self.addCleanup(stack.close)
        # Use a disposable configuration even on a workstation with a live deployment.
        root=Path(stack.enter_context(tempfile.TemporaryDirectory()))
        (root/"wrangler.jsonc").write_text(json.dumps({
            "name":"morning-briefing","routes":[{"pattern":"brief.aajoayo.com"}]
        }),encoding="utf-8")
        stack.enter_context(mock.patch.dict(self.main.__globals__,{"ROOT":root}))
        self.stdout=stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        self.secrets={"NAVER_CLIENT_ID":"local-test-id","NAVER_CLIENT_SECRET":"local-test-secret"}
        self.stored={"OTHER_TEST_BINDING"}
        stack.enter_context(mock.patch.dict(self.main.__globals__,{"find_cli":lambda:"mock-wrangler"}))
        stack.enter_context(mock.patch("sys.stdin.isatty",return_value=True))
        self.confirm=stack.enter_context(mock.patch("builtins.input",return_value=""))
        self.ask=stack.enter_context(mock.patch("getpass.getpass",side_effect=list(self.secrets.values())))
        self.net=stack.enter_context(mock.patch("http.client.HTTPSConnection"))
        self.res=self.net.return_value.getresponse.return_value
        self.res.status=200
        self.res.read.return_value=b'{"items":[]}'
        self.write_count=0
        self.cli=stack.enter_context(mock.patch("subprocess.run",side_effect=self.run_cli))

    def run_cli(self,args,**kwargs):
        self.assertEqual(args[:2],["mock-wrangler","secret"])
        self.assertEqual(args[-2:],["--name","morning-briefing"])
        self.assertEqual(kwargs["cwd"],self.main.__globals__["ROOT"])
        for k in self.secrets.values():
            self.assertNotIn(k," ".join(args))
        if args[2]=="list":
            self.assertEqual(kwargs["input"],"")
            return subprocess.CompletedProcess(args,0,json.dumps([{"name":s} for s in self.stored]))
        self.assertEqual(args[2:-2],["bulk"])
        self.assertEqual(json.loads(kwargs["input"]),self.secrets)
        self.write_count+=1
        self.stored.update(self.secrets)
        return subprocess.CompletedProcess(args,0,"done")

    def tearDown(self):
        for k in self.secrets.values():
            self.assertNotIn(k,self.stdout.getvalue())

    def test_private_cli(self):
        self.assertEqual(os.getenv("WRANGLER_WRITE_LOGS"),"false")
        self.assertEqual(os.getenv("WRANGLER_LOG_SANITIZE"),"true")
        self.assertEqual(os.getenv("WRANGLER_SEND_METRICS"),"false")
        for key in ("NODE_DEBUG","SSLKEYLOGFILE","WRANGLER_OUTPUT_FILE_DIRECTORY"):
            self.assertNotIn(key,os.environ)

    def test_verify_then_bulk(self):
        self.main()
        self.net.assert_called_once_with("naverapihub.apigw.ntruss.com",timeout=12)
        method,path=self.net.return_value.request.call_args[0]
        self.assertEqual((method,urlsplit(path).path),("GET","/search/v1/news"))
        self.assertEqual(parse_qs(urlsplit(path).query),{"query":["서울"],"display":["1"],"start":["1"],"format":["json"],"sort":["sim"]})
        headers=self.net.return_value.request.call_args[1]["headers"]
        self.assertEqual(headers["X-NCP-APIGW-API-KEY"],self.secrets["NAVER_CLIENT_SECRET"])
        self.assertEqual(headers["X-NCP-APIGW-API-KEY-ID"],self.secrets["NAVER_CLIENT_ID"])
        self.assertEqual(self.write_count,1)
        self.assertEqual(self.cli.call_count,3)
        self.assertIn("OTHER_TEST_BINDING",self.stored)
        self.assertIn("연결 완료",self.stdout.getvalue())
        self.net.return_value.close.assert_called_once()

    def test_invalid_key_never_uploaded(self):
        self.res.status=401
        with self.assertRaisesRegex(RuntimeError,"401"):
            self.main()
        self.assertEqual(self.write_count,0)
        self.net.return_value.close.assert_called_once()

    def test_redirect_never_followed(self):
        self.res.status=302
        with self.assertRaisesRegex(RuntimeError,"302"):
            self.main()
        self.assertEqual(self.net.call_count,1)
        self.assertEqual(self.write_count,0)

    def test_invalid_body_never_uploaded(self):
        self.res.read.return_value=b'{"error":"no data"}'
        with self.assertRaisesRegex(RuntimeError,"저장"):
            self.main()
        self.assertEqual(self.write_count,0)

    def test_bad_input_rejected_locally(self):
        self.ask.side_effect=["invalid\nvalue"]
        with self.assertRaisesRegex(RuntimeError,"입력값"):
            self.main()
        self.net.assert_not_called()
        self.assertEqual(self.write_count,0)

    def test_no_visible_fallback_when_terminal_cannot_hide_input(self):
        from getpass import GetPassWarning
        self.ask.side_effect=GetPassWarning()
        with self.assertRaisesRegex(RuntimeError,"비공개 입력"):
            self.main()
        self.net.assert_not_called()
        self.assertEqual(self.write_count,0)

    def test_keep_previous_without_replacement(self):
        self.stored.update(self.secrets)
        self.main()
        self.ask.assert_not_called()
        self.net.assert_not_called()
        self.assertEqual(self.write_count,0)

if __name__=="__main__":
    unittest.main()
