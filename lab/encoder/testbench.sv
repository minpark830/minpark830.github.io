module testbench;
    logic clk = 0, rst;
    logic [1:0] ab;
    wire signed [15:0] position;
    wire illegal;
    decoder dut(.*);
    integer f, n, expected, flag, cycles = 0;
    initial begin
        f = $fopen("vectors.txt","r");
        if (!f) $fatal(1,"missing vectors");
        while (!$feof(f)) begin
            n = $fscanf(f,"%d %d %d %d\n",rst,ab,expected,flag);
            if (n != 4) $fatal(1,"bad vector");
            #5 clk = 1;
            #1;
            if (position !== expected[15:0] || illegal !== flag[0])
                $fatal(1,"cycle %0d got (%0d,%0d) expected (%0d,%0d)",cycles,position,illegal,expected,flag);
            if (cycles < 320) $display("%0d %0d",position,illegal);
            cycles = cycles+1;
            #4 clk = 0;
        end
        $fclose(f);
        $finish;
    end
endmodule
