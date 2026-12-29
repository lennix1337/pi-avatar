from datetime import datetime, timedelta

from companion.brain.avisos import Avisos

NOON = datetime(2030, 5, 6, 12, 0)
ALONE = lambda left: False


def board(**more):
    return {"state": "livre", "todo": [], "down": [], "products": [], "soon": [], **more}


def due(avisos, b, **more):
    return avisos.due(b, ALONE, **{"free": True, "muffled": False, "hidden": False, "rested": True, **more})


def test_a_notice_is_given_once_even_after_a_restart(tmp_path):
    now = [NOON.timestamp()]
    new = lambda: Avisos(tmp_path / "avisos.json", lambda: now[0])
    b = board(soon=[{"id": "r", "kind": "meeting", "what": "Reunião da Lua", "at": (NOON + timedelta(minutes=10)).astimezone().isoformat()}])
    first = due(new(), b)
    assert [m.when for m in first] == ["começa em 10 minutos, às 12:10"]
    before = new()
    before.tell(due(before, b))
    assert not due(new(), b)
    now[0] += 8 * 60
    after = new()
    after.tell(last := due(after, b))
    assert [m.when for m in last] == ["começa em 2 minutos"]
    assert not due(new(), b)
    after.undo()   # cortada antes da primeira palavra: volta
    assert due(new(), b)


def test_the_first_sale_of_the_day_counts_whatever_the_card_calls_it(tmp_path):
    now = [NOON.timestamp()]
    avisos = Avisos(tmp_path / "avisos.json", lambda: now[0])
    sales = lambda n: board(today={"figures": [{"label": "venda" if n == 1 else "vendas", "value": str(n)}]})
    assert not due(avisos, board())
    avisos.tell(one := due(avisos, sales(1)))
    assert [(m.what, m.when) for m in one] == [("1 venda nova", "1 hoje")]
    now[0] += 600
    assert not due(avisos, {**sales(1), "today": {"figures": []}}) and not due(avisos, sales(1))   # cartão que some e volta não é venda
    assert [m.what for m in due(avisos, sales(3))] == ["2 vendas novas"]
