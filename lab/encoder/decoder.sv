// Sample an asynchronous encoder. A stable two-bit change is ambiguous.
// Arm at rest in 00. Signed position wraps modulo 2^16.
module decoder (
    input logic clk, rst,
    input logic [1:0] ab,
    output logic signed [15:0] position,
    output logic illegal
);
    (* ASYNC_REG = "TRUE" *) logic [1:0] meta, synced;
    logic [1:0] prev1, prev2, accepted;
    always_ff @(posedge clk) begin
        if (rst) begin
            meta <= 0;
            synced <= 0;
            prev1 <= 0;
            prev2 <= 0;
            accepted <= 0;
            position <= 0;
            illegal <= 0;
        end else begin
            meta <= ab;
            synced <= meta;
            prev1 <= synced;
            prev2 <= prev1;
            illegal <= 0;
            if (synced == prev1 && synced == prev2 && synced != accepted) begin
                accepted <= synced;
                case ({accepted,synced})
                    4'b0001,4'b0111,4'b1110,4'b1000: position <= position + 16'sd1;
                    4'b0010,4'b1011,4'b1101,4'b0100: position <= position - 16'sd1;
                    default: illegal <= 1;
                endcase
            end
        end
    end
endmodule
