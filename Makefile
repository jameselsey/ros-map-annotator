.PHONY: venv deps run clean

VENV_DIR ?= .venv
PYTHON ?= python3
PIP = $(VENV_DIR)/bin/pip
APP_PORT ?= 8501

venv:
	@if [ ! -d "$(VENV_DIR)" ]; then \
		$(PYTHON) -m venv $(VENV_DIR); \
	fi

deps: venv
	$(PIP) install -U pip
	$(PIP) install -r requirements.txt

run: venv
	$(VENV_DIR)/bin/python app.py --host 127.0.0.1 --port $(APP_PORT)

clean:
	rm -rf $(VENV_DIR) __pycache__
