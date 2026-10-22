"""A small Headband REST helper using only the Python standard library."""
import json
import os
import time
import urllib.error
import urllib.request

BASE = os.environ.get("HEADBAND_URL", "https://headband.dev")


class HeadbandError(Exception):
    def __init__(self, status, body):
        super().__init__(f"{status} {body}")
        self.status = status
        self.body = body


def hb(method, path, key, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(f"{BASE}{path}", data=data, method=method)
    req.add_header("Authorization", f"Bearer {key}")
    req.add_header("User-Agent", "headband-example-python/1.0")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            text = res.read().decode()
            return json.loads(text) if text else None
    except urllib.error.HTTPError as err:
        text = err.read().decode()
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = text
        raise HeadbandError(err.code, parsed) from None


def wait_for_task(key, index, task_uid, timeout=30):
    """Meilisearch writes return a task to poll; the other engines' tasks are already done."""
    if task_uid is None:
        return None
    deadline = time.time() + timeout
    while True:
        task = hb("GET", f"/v1/tasks/{task_uid}?index={index}", key)
        if task["status"] == "succeeded":
            return task
        if task["status"] == "failed":
            raise RuntimeError(f"task {task_uid} failed: {task.get('error')}")
        if time.time() > deadline:
            raise TimeoutError(f"task {task_uid} still {task['status']}")
        time.sleep(0.25)
