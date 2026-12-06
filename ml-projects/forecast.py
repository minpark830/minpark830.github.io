"""Train a one-hour-ahead demand model and report a forward backtest."""
from math import ceil
from zipfile import ZipFile

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error

from io_utils import fetch, save

BIKE = "https://archive.ics.uci.edu/static/public/275/bike+sharing+dataset.zip"
BIKE_SHA = "b70182d0d0508e9abbb79306ce5c0cec34869000f8220175ac83d11dbe845401"
ALPHA = 0.10
DEV = pd.Timestamp("2012-05-01")
CALIBRATION = pd.Timestamp("2012-07-01")
TEST = pd.Timestamp("2012-09-01")


def build_frame(raw):
    timestamps = pd.to_datetime(raw.dteday) + pd.to_timedelta(raw.hr, unit="h")
    assert not timestamps.duplicated().any()
    source = raw.set_index(timestamps).sort_index()
    frame = source.asfreq("h")
    hours = frame.index.hour
    days = frame.index.dayofweek
    y = frame["cnt"].rename("target")
    X = pd.DataFrame(index=frame.index)
    X["hour_sin"] = np.sin(2*np.pi*hours/24)
    X["hour_cos"] = np.cos(2*np.pi*hours/24)
    X["weekday_sin"] = np.sin(2*np.pi*days/7)
    X["weekday_cos"] = np.cos(2*np.pi*days/7)
    X["month_sin"] = np.sin(2*np.pi*(frame.index.month-1)/12)
    X["month_cos"] = np.cos(2*np.pi*(frame.index.month-1)/12)
    X["workingday"] = frame["workingday"]
    X["holiday"] = frame["holiday"]
    for lag in (1, 2, 3, 24, 48, 168):
        X[f"lag_{lag}"] = y.shift(lag)
    for span in (3, 24, 168):
        X[f"past_mean_{span}"] = y.shift(1).rolling(span, min_periods=ceil(span * 0.75)).mean()
    # Every model is scored on the same observed hours where both naive lags exist.
    result = X.join(y).dropna(subset=["target", "lag_1", "lag_168"])
    assert (result.index[1:] > result.index[:-1]).all()
    return result


def model_for(leaves):
    return HistGradientBoostingRegressor(max_iter=230, max_leaf_nodes=leaves, learning_rate=.07,
                                        l2_regularization=2, min_samples_leaf=28, random_state=30)


def quantile(scores):
    """Split-conformal finite-sample order statistic, using absolute errors."""
    length = len(scores)
    rank = min(length, ceil((length+1)*(1-ALPHA)))
    return float(np.sort(scores)[rank-1])


def rush(frame):
    hour = frame.index.hour
    return np.asarray((frame["workingday"] == 1) & (np.isin(hour,[7,8,9,16,17,18,19])))


def MAE(y, pred):
    return float(mean_absolute_error(y, pred))


def intervals(y, p, width):
    lower = np.maximum(0, p-width)
    upper = p+width
    return {"coverage": float(np.mean((lower<=y) & (y<=upper))), "width": float(np.mean(upper-lower))}


def evaluate(raw):
    frame = build_frame(raw)
    train = frame[frame.index<DEV]
    dev = frame[(frame.index>=DEV) & (frame.index<CALIBRATION)]
    refit = frame[frame.index<CALIBRATION]
    cal = frame[(frame.index>=CALIBRATION) & (frame.index<TEST)]
    test = frame[frame.index>=TEST].copy()
    cols = frame.columns.drop("target")

    weights = np.linspace(0,1,11)
    weight = min(weights,key=lambda w:MAE(dev.target,w*dev.lag_1+(1-w)*dev.lag_168))
    validation = {}
    for leaves in (15, 31, 63):
        model = model_for(leaves).fit(train[cols],train.target)
        validation[leaves] = MAE(dev.target,model.predict(dev[cols]))
    selected = min(validation,key=validation.get)
    model = model_for(selected).fit(refit[cols],refit.target)

    cal_errors = np.abs(cal.target - np.maximum(0,model.predict(cal[cols])))
    cal_rush = rush(cal)
    bands = {"pooled": quantile(cal_errors), "rush": quantile(cal_errors[cal_rush]),
             "other": quantile(cal_errors[~cal_rush])}
    test["model"] = np.maximum(0,model.predict(test[cols]))
    test["baseline"] = weight*test.lag_1+(1-weight)*test.lag_168
    test["group"] = rush(test)
    test["band"] = np.where(test.group,bands["rush"],bands["other"])

    def summary(subset):
        return {
            "n":len(subset),
            "mae":{key:MAE(subset.target,subset[key]) for key in ["lag_1","lag_168","baseline","model"]},
            "pooled":intervals(subset.target,subset.model,bands["pooled"]),
            "adaptive":intervals(subset.target,subset.model,subset.band),
        }

    week_start = ["2012-09-10","2012-10-08","2012-11-19","2012-12-17"]
    weeks = []
    for start in week_start:
        timeline = pd.date_range(start,periods=168,freq="h")
        week = test.reindex(timeline)
        rows = []
        for row in week[["target","model","baseline","band"]].itertuples(index=False):
            rows.append(None if pd.isna(row.target) else [int(row.target),round(row.model,1),
                        round(row.baseline,1),round(row.band,1)])
        weeks.append({"start":start,"rows":rows})
    return {
        "counts":{"raw":len(raw),"train":len(train),"dev":len(dev),"refit":len(refit),"cal":len(cal),"test":len(test)},
        "test":summary(test),
        "monthly":[{"month":str(month), **summary(subset)} for month,subset in test.groupby(test.index.to_period("M"))],
        "slices":[{"name":"Working-day commute hours", **summary(test[test.group])},
                  {"name":"Other hours", **summary(test[~test.group])}],
        "calibration":bands,"baselineWeight":float(weight),"validation":validation,"maxLeaves":selected,"weeks":weeks,
    }


if __name__ == "__main__":
    with ZipFile(fetch("bike-sharing.zip",BIKE,BIKE_SHA)) as z:
        with z.open("hour.csv") as file:
            result = evaluate(pd.read_csv(file))
    save("demand.json",result)
    print(result["counts"],result["test"],result["baselineWeight"],result["maxLeaves"])
