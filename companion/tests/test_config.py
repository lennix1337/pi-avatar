import subprocess
import sys

import pytest

from companion.config import ConfigError, load_config


def test_json_quebrado_vira_erro_que_nomeia_arquivo_e_linha(tmp_path):
    p = tmp_path / "companion.json"
    p.write_text('{\n  "name": "Ana",\n  "port": ,\n}', encoding="utf-8")
    with pytest.raises(ConfigError) as exc:
        load_config(p)
    msg = str(exc.value)
    assert str(p) in msg
    assert "linha 3" in msg
    assert "coluna 11" in msg


def test_raiz_que_nao_e_objeto_vira_erro(tmp_path):
    p = tmp_path / "companion.json"
    p.write_text("[1, 2]", encoding="utf-8")
    with pytest.raises(ConfigError, match="objeto"):
        load_config(p)


def test_arquivo_ausente_usa_os_padroes(tmp_path):
    assert load_config(tmp_path / "nada.json").name == "Jujuba"


def test_valores_validos_sobrepoem_e_tipo_errado_e_ignorado(tmp_path):
    p = tmp_path / "companion.json"
    p.write_text('{"name": "Ana", "port": "x", "initiative": {"silence_s": 10}}', encoding="utf-8")
    cfg = load_config(p)
    assert (cfg.name, cfg.port, cfg.initiative.silence_s) == ("Ana", 47800, 10.0)


def test_cli_mostra_mensagem_curta_sem_traceback(tmp_path):
    p = tmp_path / "companion.json"
    p.write_text("{oops", encoding="utf-8")
    r = subprocess.run(
        [sys.executable, "-m", "companion", "--doctor", "--config", str(p)],
        capture_output=True, text=True, timeout=30,
    )
    assert r.returncode == 2
    assert "Traceback" not in r.stderr
    assert str(p) in r.stderr
    assert "Configuração inválida:" in r.stderr


def test_aninhamento_profundo_vira_config_error(tmp_path):
    f = tmp_path / "companion.json"
    f.write_text('{"a": ' + "[" * 200000 + "]" * 200000 + "}", encoding="utf-8")
    with pytest.raises(ConfigError, match="aninhamento|profund"):
        load_config(f)


def test_nan_vira_config_error(tmp_path):
    f = tmp_path / "companion.json"
    f.write_text('{"port": NaN}', encoding="utf-8")
    with pytest.raises(ConfigError):
        load_config(f)


def test_inteiro_gigante_vira_config_error(tmp_path):
    import os

    f = tmp_path / "companion.json"
    f.write_text('{"port": ' + "9" * 5000 + "}", encoding="utf-8")
    code = "import sys; from companion.config import ConfigError, load_config\ntry:\n    load_config(sys.argv[1])\nexcept ConfigError:\n    sys.exit(0)\nsys.exit(1)"
    env = {**os.environ, "PYTHONINTMAXSTRDIGITS": "4300"}
    r = subprocess.run([sys.executable, "-c", code, str(f)], env=env, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_ctrl_c_no_doctor_nao_vira_sucesso(monkeypatch):
    from companion import __main__ as m

    def interrompido(_args):
        raise KeyboardInterrupt

    monkeypatch.setattr(m, "_doctor", interrompido)
    monkeypatch.setattr(sys, "argv", ["companion", "--doctor"])
    with pytest.raises(KeyboardInterrupt):
        m.main()
