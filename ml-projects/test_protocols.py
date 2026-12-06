import unittest

import numpy as np
import pandas as pd

from forecast import build_frame, quantile
from retrieval import ranking, fuse, measure


class ForecastTests(unittest.TestCase):
    def test_future_targets_do_not_enter_features(self):
        index = pd.date_range("2012-01-01", periods=200, freq="h")
        raw = pd.DataFrame({"dteday":index.normalize(),"hr":index.hour,"workingday":1,"holiday":0,"cnt":np.arange(len(index))})
        original = build_frame(raw)
        target_time = index[180]
        raw.loc[180:,"cnt"] += 100_000
        changed = build_frame(raw)
        a = original.loc[target_time].drop("target")
        b = changed.loc[target_time].drop("target")
        pd.testing.assert_series_equal(a,b)
        self.assertNotEqual(original.loc[target_time,"target"],changed.loc[target_time,"target"])
        self.assertNotEqual(original.loc[index[181],"lag_1"],changed.loc[index[181],"lag_1"])

    def test_calibration_order_statistic(self):
        self.assertEqual(quantile(np.arange(1,20)),18)


class RetrievalTests(unittest.TestCase):
    def test_metrics_for_ideal_and_reversed_two_hits(self):
        ids = ["a","b","c"]
        self.assertEqual(measure([0,1,2],{"a","b"},ids),[1.0,1.0,1.0])
        recall, ndcg, reciprocal = measure([2,0,1],{"a","b"},ids)
        self.assertEqual((recall,reciprocal),(1.0,.5))
        self.assertLess(ndcg,1.0)

    def test_fusion_rewards_agreement(self):
        ranks_a = ranking(np.array([[7.0,8.0,1.0,3.0]]))
        ranks_b = ranking(np.array([[6.0,0.0,7.0,1.0]]))
        self.assertEqual(int(ranking(fuse(ranks_a,ranks_b))[0,0]),0)


if __name__ == "__main__":
    unittest.main()
